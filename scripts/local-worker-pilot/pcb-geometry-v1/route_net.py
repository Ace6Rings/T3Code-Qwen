"""Pure conservative single-layer, single-net geometric candidate router.
No KiCad, filesystem, network, model, or PCB signoff. Integer coordinate units.
"""
from heapq import heappush, heappop

MAX_COORD = 10**9
MAX_NODES = 100_000
MAX_TERMINALS = 32
MAX_OBSTACLE_SEGMENTS = 512
MAX_EDGE_TESTS = 500_000
MAX_GEOMETRY_TESTS = 8_000_000
MAX_EXPANSIONS = 300_000

class RouteError(ValueError):
    pass

def require(ok, code):
    if not ok:
        raise RouteError(code)

def integer(x):
    return type(x) is int and abs(x) <= MAX_COORD

def point(x):
    require(type(x) in (list, tuple) and len(x) == 2 and all(integer(v) for v in x), "point")
    return tuple(x)

def rect(x):
    require(type(x) in (list, tuple) and len(x) == 4 and all(integer(v) for v in x), "rectangle")
    require(x[0] < x[2] and x[1] < x[3], "rectangle-order")
    return tuple(x)

def exact(d, keys):
    require(type(d) is dict and set(d) == set(keys), "schema")

def seq(x, lo, hi):
    require(type(x) in (list, tuple) and lo <= len(x) <= hi, "count")
    return x

def inside(p, r):
    return r[0] <= p[0] <= r[2] and r[1] <= p[1] <= r[3]

def double(p):
    return (2*p[0], 2*p[1])

def cross(a, b, c):
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])

def on_segment(p, a, b):
    return cross(a,b,p) == 0 and min(a[0],b[0]) <= p[0] <= max(a[0],b[0]) and min(a[1],b[1]) <= p[1] <= max(a[1],b[1])

def intersects(a,b,c,d):
    ab_c,ab_d,cd_a,cd_b = cross(a,b,c),cross(a,b,d),cross(c,d,a),cross(c,d,b)
    if ((ab_c>0>ab_d or ab_d>0>ab_c) and (cd_a>0>cd_b or cd_b>0>cd_a)):
        return True
    return (ab_c==0 and on_segment(c,a,b)) or (ab_d==0 and on_segment(d,a,b)) or (cd_a==0 and on_segment(a,c,d)) or (cd_b==0 and on_segment(b,c,d))

def point_near_segment(p,a,b,r2):
    vx,vy=b[0]-a[0],b[1]-a[1]
    wx,wy=p[0]-a[0],p[1]-a[1]
    n=vx*vx+vy*vy
    dot=wx*vx+wy*vy
    if n==0 or dot<=0:
        return wx*wx+wy*wy <= r2
    if dot>=n:
        dx,dy=p[0]-b[0],p[1]-b[1]
        return dx*dx+dy*dy <= r2
    return (vx*wy-vy*wx)**2 <= r2*n

def near_segments(a,b,c,d,r2):
    return intersects(a,b,c,d) or point_near_segment(a,c,d,r2) or point_near_segment(b,c,d,r2) or point_near_segment(c,a,b,r2) or point_near_segment(d,a,b,r2)

def box(a,b):
    return min(a[0],b[0]),min(a[1],b[1]),max(a[0],b[0]),max(a[1],b[1])

def separated(a,b,r):
    return a[2]+r < b[0] or b[2]+r < a[0] or a[3]+r < b[1] or b[3]+r < a[1]

def direction(a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]
    if (dx==0 and dy==0) or (dx and dy and abs(dx)!=abs(dy)):
        return None
    return ((dx>0)-(dx<0),(dy>0)-(dy<0))

def cost(a,b):
    d=direction(a,b)
    require(d is not None,"non-orthogonal-or-45")
    return max(abs(b[0]-a[0]),abs(b[1]-a[1]))*(1414 if d[0] and d[1] else 1000)

def clean(path):
    out=[]
    for p in path:
        if not out or p!=out[-1]: out.append(p)
    return tuple(out)

def compress(path):
    out=[]
    for p in clean(path):
        if len(out)>=2 and direction(out[-2],out[-1])==direction(out[-1],p):
            out[-1]=p
        else:
            out.append(p)
    return tuple(out)

class Geometry:
    def __init__(self,spec):
        exact(spec,("board","terminals","rectangles","tracks","width","clearance","edge_clearance","grid","grid_origin"))
        self.board=rect(spec["board"])
        self.origin=point(spec["grid_origin"])
        for k in ("width","grid"): require(integer(spec[k]) and spec[k]>0,k)
        for k in ("clearance","edge_clearance"): require(integer(spec[k]) and spec[k]>=0,k)
        self.step=spec["grid"]
        # Doubled units: radius of width-w trace = w, clearance = 2*c.
        self.edge_margin=spec["width"]+2*spec["edge_clearance"]
        self.base_margin=spec["width"]+2*spec["clearance"]
        self.term={}
        for t in seq(spec["terminals"],2,MAX_TERMINALS):
            exact(t,("id","point","pad"))
            tid=t["id"]
            require(type(tid) is str and 0<len(tid)<=80 and tid not in self.term and all(32<=ord(ch)<127 for ch in tid),"terminal-id")
            p,r=point(t["point"]),rect(t["pad"])
            require(inside(p,r) and inside((r[0],r[1]),self.board) and inside((r[2],r[3]),self.board),"terminal-pad")
            require(p not in self.term.values(),"duplicate-terminal")
            self.term[tid]=p
        self.obstacles=[]
        for r0 in seq(spec["rectangles"],0,MAX_OBSTACLE_SEGMENTS):
            r=tuple(v*2 for v in rect(r0))
            a,b,c,d=(r[0],r[1]),(r[2],r[1]),(r[2],r[3]),(r[0],r[3])
            self.obstacles.append(("rect",r,((a,b),(b,c),(c,d),(d,a)),self.base_margin))
        for tr in seq(spec["tracks"],0,MAX_OBSTACLE_SEGMENTS):
            exact(tr,("points","width"))
            w=tr["width"];require(integer(w) and w>0,"obstacle-width")
            ps=[double(point(p)) for p in seq(tr["points"],2,MAX_OBSTACLE_SEGMENTS+1)]
            for a,b in zip(ps,ps[1:]):
                require(a!=b,"zero-obstacle-segment")
                require(len(self.obstacles)<MAX_OBSTACLE_SEGMENTS,"obstacle-budget")
                self.obstacles.append(("track",box(a,b),((a,b),),self.base_margin+w))
        self.cache={}
        self.edge_tests=0
        self.geometry_tests=0
        self.expansions=0
        # Restrict grid to bounding board; exact inset tested separately.
        x1,y1,x2,y2=self.board; ox,oy=self.origin; g=self.step
        self.ix0=(x1-ox+g-1)//g; self.ix1=(x2-ox)//g
        self.iy0=(y1-oy+g-1)//g; self.iy1=(y2-oy)//g
        self.nodes=max(0,self.ix1-self.ix0+1)*max(0,self.iy1-self.iy0+1)
        require(0<self.nodes<=MAX_NODES,"grid-budget")
        require(all(self.clear(p,p,allow_point=True) for p in self.term.values()),"blocked-terminal")

    def in_board(self,p):
        x,y=double(p);a,b,c,d=(2*v for v in self.board);m=self.edge_margin
        # Strict greater than requested clearance (no tangent/equality claim).
        return a+m<x<c-m and b+m<y<d-m

    def clear(self,a,b,allow_point=False):
        if a==b and not allow_point: return False
        if a!=b and direction(a,b) is None:return False
        key=tuple(sorted((a,b)))
        if key in self.cache:return self.cache[key]
        self.edge_tests+=1
        require(self.edge_tests<=MAX_EDGE_TESTS,"edge-budget")
        ok=self.in_board(a) and self.in_board(b)
        if ok:
            aa,bb=double(a),double(b);abb=box(aa,bb)
            for kind,ob,edges,r in self.obstacles:
                self.geometry_tests+=1
                require(self.geometry_tests<=MAX_GEOMETRY_TESTS,"geometry-budget")
                if separated(abb,ob,r): continue
                if kind=="rect" and (inside(aa,ob) or inside(bb,ob)):
                    ok=False;break
                if any(near_segments(aa,bb,c,d,r*r) for c,d in edges):
                    ok=False;break
        self.cache[key]=ok
        return ok

    def grid_node(self,i,j):
        return self.origin[0]+i*self.step,self.origin[1]+j*self.step

    def neighbors(self,p):
        x,y=p;g=self.step
        for dx,dy in ((-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)):
            q=x+dx*g,y+dy*g
            if self.clear(p,q):yield q

    def connectors(self,p):
        """At most a 5x5 local connector neighborhood, exact legal L/45+orth legs."""
        ox,oy=self.origin;g=self.step
        ix=(p[0]-ox)//g;iy=(p[1]-oy)//g
        result={}
        for i in range(max(self.ix0,ix-2),min(self.ix1,ix+2)+1):
            for j in range(max(self.iy0,iy-2),min(self.iy1,iy+2)+1):
                q=self.grid_node(i,j)
                if not self.in_board(q):continue
                dx,dy=q[0]-p[0],q[1]-p[1]
                sx,sy=(dx>0)-(dx<0),(dy>0)-(dy<0)
                diag=min(abs(dx),abs(dy))
                candidates=[clean((p,(q[0],p[1]),q)),clean((p,(p[0],q[1]),q)),
                    clean((p,(p[0]+sx*diag,p[1]+sy*diag),q)),
                    clean((p,(p[0]+sx*(abs(dx)-diag),p[1]+sy*(abs(dy)-diag)),q))]
                best=None
                for path in candidates:
                    if all(self.clear(a,b) for a,b in zip(path,path[1:])) and self.clear(q,q,True):
                        c=sum(cost(a,b) for a,b in zip(path,path[1:]))
                        v=(c,path)
                        if best is None or v<best:best=v
                if best is not None:result[q]=best
        require(result,"no-terminal-connector")
        return result

    def connect(self,sources,targets):
        dist={};prev={};heap=[]
        for q,(c,_) in sorted(sources.items()):
            dist[q]=c;prev[q]=None;heappush(heap,(c,q))
        by_node={}
        for tid,connections in sorted(targets.items()):
            for q,(c,path) in connections.items():
                by_node.setdefault(q,[]).append((tid,c,path))
        best=None
        while heap:
            d,p=heappop(heap)
            if d!=dist.get(p):continue
            if best is not None and d>best[0]:break
            self.expansions+=1;require(self.expansions<=MAX_EXPANSIONS,"search-budget")
            for tid,c,path in by_node.get(p,()):
                candidate=(d+c,tid,p,path)
                if best is None or candidate<best:best=candidate
            for q in self.neighbors(p):
                nd=d+cost(p,q)
                if nd<dist.get(q,float("inf")):
                    dist[q]=nd;prev[q]=p;heappush(heap,(nd,q))
        require(best is not None,"no-route")
        _,tid,last,tail=best
        grid=[last]
        while prev[grid[-1]] is not None:grid.append(prev[grid[-1]])
        grid.reverse()
        start=sources[grid[0]][1]
        path=compress((*start,*grid[1:],*tuple(reversed(tail))[1:]))
        require(len(path)>=2,"zero-branch")
        return tid,tuple(grid),path

def plan_route(spec):
    """Candidate branches from sorted root terminal to all targets. No partial return on failure."""
    g=Geometry(spec)
    con={tid:g.connectors(p) for tid,p in sorted(g.term.items())}
    root=min(con);remaining={tid:cs for tid,cs in con.items() if tid!=root}
    sources=con[root];tree=set();branches=[];prior_segments=[];covered={root}
    while remaining:
        tid,grid,path=g.connect(sources,remaining)
        require(path[-1]==g.term[tid],"target-endpoint")
        if not branches:
            require(path[0]==g.term[root],"root-endpoint")
        else:
            require(any(on_segment(path[0],a,b) for a,b in prior_segments),"branch-disconnected")
        segments=list(zip(path,path[1:]))
        require(all(direction(a,b) is not None and g.clear(a,b) for a,b in segments),"final-obstruction")
        prior_segments.extend(segments)
        branches.append({"from":root if not branches else "tree","to":tid,"points":[list(p) for p in path]})
        covered.add(tid);tree.update(grid);del remaining[tid]
        sources={p:(0,(p,)) for p in tree}
    require(covered==set(g.term) and len(branches)==len(g.term)-1,"connectivity")
    return {"status":"CANDIDATE_ONLY_REQUIRES_DRC","root":root,"width":spec["width"],"branches":branches,
            "stats":{"grid_nodes":g.nodes,"expanded":g.expansions,"edge_tests":g.edge_tests,
                     "geometry_tests":g.geometry_tests,"weighted_length":sum(cost(a,b) for a,b in prior_segments)}}
