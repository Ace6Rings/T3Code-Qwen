import copy
import random
import unittest
from fractions import Fraction as F
from route_net import plan_route,RouteError,near_segments,point_near_segment,Geometry

def term(tid,p):
    x,y=p
    return {"id":tid,"point":[x,y],"pad":[x-1,y-1,x+1,y+1]}

def spec(terms,rectangles=(),tracks=(),board=(0,0,100,100),width=2,clearance=2,grid=5):
    return {"board":list(board),"terminals":[term(tid,p) for tid,p in terms],
        "rectangles":[list(r) for r in rectangles],"tracks":list(tracks),"width":width,
        "clearance":clearance,"edge_clearance":1,"grid":grid,"grid_origin":[0,0]}

# Independent exact rational geometry reference, not planner collision functions.
def sub(a,b):return a[0]-b[0],a[1]-b[1]
def det(a,b):return a[0]*b[1]-a[1]*b[0]
def dot(a,b):return a[0]*b[0]+a[1]*b[1]
def point_dist(p,a,b):
    v=sub(b,a);w=sub(p,a);n=dot(v,v)
    if not n:return F(dot(w,w))
    t=max(F(0),min(F(1),F(dot(w,v),n)))
    diff=(F(w[0])-t*v[0],F(w[1])-t*v[1])
    return dot(diff,diff)
def segment_dist(a,b,c,d):
    v,w=sub(b,a),sub(d,c);z=sub(c,a);den=det(v,w)
    if den:
        t,u=F(det(z,w),den),F(det(z,v),den)
        if 0<=t<=1 and 0<=u<=1:return F(0)
    return min(point_dist(a,c,d),point_dist(b,c,d),point_dist(c,a,b),point_dist(d,a,b))
def assert_candidate(tc,s,p):
    tc.assertEqual(p["status"],"CANDIDATE_ONLY_REQUIRES_DRC")
    terms={t["id"]:tuple(t["point"]) for t in s["terminals"]}
    reached={p["root"]};prior=[]
    m=F(s["width"],2)+s["edge_clearance"];x1,y1,x2,y2=s["board"]
    for branch in p["branches"]:
        path=list(map(tuple,branch["points"]))
        tc.assertEqual(path[-1],terms[branch["to"]]);tc.assertNotIn(branch["to"],reached)
        if not prior:tc.assertEqual(path[0],terms[p["root"]])
        else:tc.assertTrue(any(point_dist(path[0],a,b)==0 for a,b in prior))
        for a,b in zip(path,path[1:]):
            dx,dy=abs(b[0]-a[0]),abs(b[1]-a[1])
            tc.assertTrue(dx+dy>0 and (dx==0 or dy==0 or dx==dy))
            for x,y in (a,b):tc.assertTrue(x1+m<x<x2-m and y1+m<y<y2-m)
            for r in s["rectangles"]:
                u,v,w,z=(r[0],r[1]),(r[2],r[1]),(r[2],r[3]),(r[0],r[3])
                for q in (a,b):tc.assertFalse(r[0]<=q[0]<=r[2] and r[1]<=q[1]<=r[3])
                lim=F(s["width"],2)+s["clearance"]
                tc.assertGreater(min(segment_dist(a,b,c,d) for c,d in ((u,v),(v,w),(w,z),(z,u))),lim*lim)
            for tr in s["tracks"]:
                lim=F(s["width"]+tr["width"],2)+s["clearance"]
                for c,d in zip(tr["points"],tr["points"][1:]):tc.assertGreater(segment_dist(a,b,c,d),lim*lim)
            prior.append((a,b))
        reached.add(branch["to"])
    tc.assertEqual(reached,set(terms));tc.assertEqual(len(p["branches"]),len(terms)-1)

class RoutingTests(unittest.TestCase):
    def test_fractional_geometry_reference_1000_pairs(self):
        rng=random.Random(42)
        for _ in range(1000):
            a,b,c,d=[(rng.randrange(-12,13),rng.randrange(-12,13)) for _ in range(4)]
            r=rng.randrange(0,8)
            self.assertEqual(bool(near_segments(a,b,c,d,r*r)),segment_dist(a,b,c,d)<=r*r)
            self.assertEqual(point_near_segment(a,c,d,r*r),point_dist(a,c,d)<=r*r)

    def test_multi_terminal_off_grid_orthogonal_45(self):
        s=spec([("G1",(11,13)),("G2",(87,24)),("G3",(52,83)),("G4",(22,66))])
        p=plan_route(s);assert_candidate(self,s,p)
        self.assertEqual(plan_route(s),p)
        self.assertTrue(any(abs(a[0]-b[0])==abs(a[1]-b[1])>0 for br in p["branches"] for a,b in zip(br["points"],br["points"][1:])))

    def test_rectangular_detour(self):
        s=spec([("A",(10,50)),("B",(90,50)),("C",(85,82))],[(39,30,61,70)])
        p=plan_route(s);assert_candidate(self,s,p)
        self.assertTrue(any(q[1]<27 or q[1]>73 for br in p["branches"] for q in br["points"]))

    def test_track_polyline_detour(self):
        s=spec([("A",(10,15)),("B",(86,84)),("C",(90,15))],[(30,40,42,55)],
               [{"points":[[35,72],[62,45],[78,20]],"width":4}])
        p=plan_route(s);assert_candidate(self,s,p)

    def test_exact_tangent_rejected(self):
        s=spec([("A",(10,20)),("B",(90,20))],[(30,23,60,28)],width=2,clearance=2)
        g=Geometry(s)
        self.assertFalse(g.clear((10,20),(90,20))) # radius 1 + clearance 2 = 3, exact tangent
        self.assertTrue(g.clear((10,19),(90,19)))
        p=plan_route(s);assert_candidate(self,s,p)

    def test_odd_width_and_diagonal_track_clearance(self):
        s=spec([("A",(10,15)),("B",(90,85))],tracks=[{"points":[[30,55],[65,20]],"width":3}],width=3,clearance=2)
        p=plan_route(s);assert_candidate(self,s,p)

    def test_narrow_wall_blocks(self):
        s=spec([("A",(10,50)),("B",(90,50))],[(48,0,52,100)])
        with self.assertRaisesRegex(RouteError,"no-route"):plan_route(s)

    def test_blocked_terminal(self):
        s=spec([("A",(10,50)),("B",(90,50))],[(11,49,13,51)])
        with self.assertRaisesRegex(RouteError,"blocked-terminal"):plan_route(s)

    def test_same_net_branch_tree(self):
        s=spec([("C",(50,80)),("B",(90,50)),("A",(10,50))],[(45,40,55,48)])
        p=plan_route(s);assert_candidate(self,s,p)
        self.assertEqual(p["root"],"A");self.assertEqual(p["branches"][1]["from"],"tree")
        t=copy.deepcopy(s);t["terminals"].reverse();self.assertEqual(plan_route(t),p)

    def test_invalid_schema_bounds_and_unsupported(self):
        base=spec([("A",(10,20)),("B",(90,20))])
        changes=[("width",0),("width",True),("grid",0),("grid",1),("board",[0,0,100000,100000]),
                 ("clearance",-1),("edge_clearance",-1),("grid_origin",[0,0.5]),("rectangles",[[3,3,2,4]]),
                 ("tracks",[{"width":2,"points":[[10,10],[10,10]]}]),("unknown","x")]
        for k,v in changes:
            s=copy.deepcopy(base);s[k]=v
            if k=="grid":s["board"]=[0,0,1000,1000] if v==1 else s["board"]
            with self.subTest(k=k,v=v):
                with self.assertRaises(RouteError):plan_route(s)

    def test_pad_location_and_duplicate_terminal(self):
        s=spec([("A",(10,20)),("B",(90,20))]);s["terminals"][1]["pad"]=[1,1,2,2]
        with self.assertRaisesRegex(RouteError,"terminal-pad"):plan_route(s)
        with self.assertRaisesRegex(RouteError,"duplicate-terminal"):plan_route(spec([("A",(10,20)),("B",(10,20))]))

    def test_board_edge_strict_clearance(self):
        s=spec([("A",(2,50)),("B",(90,50))],width=2)
        with self.assertRaisesRegex(RouteError,"blocked-terminal"):plan_route(s) # radius1 + edge clearance1

    def test_diagonal_crossing_obstacle_not_just_endpoints(self):
        s=spec([("A",(10,10)),("B",(90,90))],[(40,40,50,50)])
        g=Geometry(s);self.assertFalse(g.clear((10,10),(90,90)))
        assert_candidate(self,s,plan_route(s))

    def test_no_zero_length_route_and_grid_budget(self):
        s=spec([("A",(11,11)),("B",(12,12))],width=1,clearance=0,grid=10)
        assert_candidate(self,s,plan_route(s))
        s["board"]=[0,0,10000,10000];s["grid"]=1
        with self.assertRaisesRegex(RouteError,"grid-budget"):plan_route(s)

if __name__=="__main__":unittest.main(verbosity=2)
