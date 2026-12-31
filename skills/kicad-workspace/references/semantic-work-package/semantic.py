"""Pure restricted semantic work packages for trusted parent. Never applies to a PCB."""
import hashlib,json,re,uuid
MAX_BYTES=1_000_000
MAX_OBJECTS=256
MAX_LEAVES=32
MAX_EDITS=64
LIMIT=1_000_000_000
FIELDS=('x_nm','y_nm')
class Rejected(ValueError):
    def __init__(self,why,ids=()):
        super().__init__(why);self.ids=tuple(ids)
def require(ok,why,ids=()):
    if not ok: raise Rejected(why,ids)
def exact(x,keys):
    require(type(x) is dict and set(x)==set(keys),'unexpected fields')
def valid_int(x,lo=-LIMIT,hi=LIMIT):
    require(type(x) is int and lo<=x<=hi,'integer nm out of range')
    return x
def uid(x):
    require(type(x) is str and len(x)==36,'UUID')
    try: require(str(uuid.UUID(x))==x,'UUID canonical')
    except (ValueError,AttributeError): raise ValueError('UUID')
    return x
def digest(x):
    return hashlib.sha256(encode(x)).hexdigest()
def rawsha(raw): return hashlib.sha256(raw).hexdigest()
def pairs(xs):
    out={}
    for k,v in xs:
        require(k not in out,'duplicate JSON key');out[k]=v
    return out
def reject_constant(x): raise ValueError('nonfinite JSON')
def encode(x):
    try: b=json.dumps(x,ensure_ascii=True,allow_nan=False,sort_keys=True,separators=(',',':')).encode('ascii')
    except (TypeError,ValueError,RecursionError) as e: raise ValueError('encoding') from e
    require(len(b)<=MAX_BYTES,'bytes limit')
    return b
def decode(b):
    require(type(b) is bytes and 0<len(b)<=MAX_BYTES,'bytes limit')
    try: x=json.loads(b.decode('utf-8','strict'),object_pairs_hook=pairs,parse_constant=reject_constant)
    except (ValueError,UnicodeError,RecursionError) as e: raise ValueError('invalid JSON') from e
    encode(x);return x
def rect(r):
    require(type(r) is list and len(r)==4,'rectangle')
    for n in r:valid_int(n)
    require(r[0]<r[2] and r[1]<r[3],'rectangle order');return r
def inside(a,b):
    return b[0]<=a[0] and b[1]<=a[1] and a[2]<=b[2] and a[3]<=b[3]
def inset(a,cl):
    return rect([a[0]+cl,a[1]+cl,a[2]-cl,a[3]-cl])
def separated(a,b,cl):
    return a[2]+cl<b[0] or b[2]+cl<a[0] or a[3]+cl<b[1] or b[3]+cl<a[1]
def bbox(o):
    r=[o['extent_nm'][0]+o['x_nm'],o['extent_nm'][1]+o['y_nm'],o['extent_nm'][2]+o['x_nm'],o['extent_nm'][3]+o['y_nm']]
    return rect(r)
def check_sha(x):
    require(type(x) is str and re.fullmatch('[0-9a-f]{64}',x) is not None,'digest')
def snapshot(s):
    exact(s,('version','native_sha','rules_sha','outline','clearance_nm','objects','obstacles'))
    require(s['version']=='silk-snapshot-v1','snapshot version')
    check_sha(s['native_sha']);check_sha(s['rules_sha']);rect(s['outline']);valid_int(s['clearance_nm'],0,10_000_000)
    require(type(s['objects']) is list and 1<=len(s['objects'])<=MAX_OBJECTS,'object count')
    require(type(s['obstacles']) is list and len(s['obstacles'])<=MAX_OBJECTS,'obstacles count')
    seen=set()
    for o in s['objects']:
        exact(o,('id','kind','layer','fixed','x_nm','y_nm','extent_nm'))
        k=uid(o['id']);require(k not in seen,'duplicate object');seen.add(k)
        require(o['kind']=='footprint-reference-text' and o['layer'] in ('F.SilkS','B.SilkS') and type(o['fixed']) is bool,'unsupported object')
        valid_int(o['x_nm']);valid_int(o['y_nm']);rect(o['extent_nm']);bbox(o)
    for o in s['obstacles']:
        exact(o,('id','layer','box_nm'));k=uid(o['id']);require(k not in seen,'duplicate obstacle');seen.add(k)
        require(o['layer'] in ('F.SilkS','B.SilkS'),'obstacle layer');rect(o['box_nm'])
    encode(s);return {o['id']:o for o in s['objects']}
def issue(s,request_id,ids,read_ids,region):
    # Trusted parent supplies current complete conservative projection, explicit ids, region.
    objects=snapshot(s);uid(request_id);rect(region)
    require(inside(region,inset(s['outline'],s['clearance_nm'])),'region outside outline clearance')
    for seq in (ids,read_ids):
        require(type(seq) is list and len(seq)<=MAX_EDITS,'scope count')
        for k in seq: uid(k);require(k in objects,'unknown scope')
        require(len(seq)==len(set(seq)),'duplicate scope')
    require(ids and not set(ids)&set(read_ids),'read/write overlap or empty grant')
    edits=[]
    for k in sorted(ids):
        o=objects[k];require(not o['fixed'],'fixed object')
        require(inside(bbox(o),region),'initial object outside region')
        edits.append({'id':k,'layer':o['layer'],'extent_nm':o['extent_nm'],'before':{f:o[f] for f in FIELDS},'before_sha':{f:digest(o[f]) for f in FIELDS}})
    reads=[{'id':k,'layer':objects[k]['layer'],'box_nm':bbox(objects[k]),'sha':digest(objects[k])} for k in sorted(read_ids)]
    # Only anonymous local geometric blockers. No names, filesystem, native board data.
    cl=s['clearance_nm']; obstacles=[]
    for o in s['obstacles']+[{ 'id':o['id'],'layer':o['layer'],'box_nm':bbox(o)} for o in s['objects'] if o['id'] not in ids]:
        if not separated(region,o['box_nm'],cl):
            obstacles.append({'layer':o['layer'],'box_nm':o['box_nm']})
    packet={'version':'silk-packet-v1','request_id':request_id,'base_sha':digest(s),'region_nm':region,'clearance_nm':cl,'edits':edits,'reads':reads,'obstacles':sorted(obstacles,key=encode)}
    return encode(packet)
def merge(base_raw,offers):
    # Parent-only: exact original bytes, original issued scope plans, exact packet bytes,
    # raw output as untrusted data. Never accepts worker-issued scope or performs I/O.
    s=decode(base_raw);objects=snapshot(s)
    require(type(offers) is list and 1<=len(offers)<=MAX_LEAVES,'leaf count')
    seen_req=set();writes={};reads=set();receipts=[]
    for item in offers:
        exact(item,('scope','packet','response'))
        plan=item['scope'];exact(plan,('request_id','ids','read_ids','region'))
        canonical=issue(s,plan['request_id'],plan['ids'],plan['read_ids'],plan['region'])
        require(type(item['packet']) is bytes and item['packet']==canonical,'issued packet mismatch')
        p=decode(canonical);rid=p['request_id']
        require(rid not in seen_req,'duplicate request');seen_req.add(rid)
        r=decode(item['response']);exact(r,('version','request_id','packet_sha','moves'))
        require(r['version']=='silk-moves-v1' and r['request_id']==rid and r['packet_sha']==rawsha(canonical),'response binding')
        require(type(r['moves']) is list and 1<=len(r['moves'])<=MAX_EDITS,'move count')
        authorized={e['id']:e for e in p['edits']};local=set()
        for m in r['moves']:
            exact(m,('id','before_sha','x_nm','y_nm'))
            k=uid(m['id']);require(k in authorized and k not in local and k not in writes,'unknown, duplicate, or conflicting write',(rid,))
            exact(m['before_sha'],FIELDS)
            require(m['before_sha']==authorized[k]['before_sha'],'field stale',(rid,k))
            xy=(valid_int(m['x_nm']),valid_int(m['y_nm']))
            require(xy!=(objects[k]['x_nm'],objects[k]['y_nm']),'no-op')
            moved=dict(objects[k],x_nm=xy[0],y_nm=xy[1])
            require(inside(bbox(moved),p['region_nm']),'region violation',(rid,k))
            cl=p['clearance_nm']
            require(all(o['layer']!=moved['layer'] or separated(bbox(moved),o['box_nm'],cl) for o in p['obstacles']),'packet obstacle collision',(rid,k))
            writes[k]=moved;local.add(k)
        # Exact complete move scope. A parent may issue a smaller scope instead.
        require(local==set(authorized),'missing authorized write')
        reads.update(plan['read_ids'])
        receipts.append({'request_id':rid,'packet_sha':rawsha(canonical),'response_sha':rawsha(item['response'])})
    require(not reads&set(writes),'read-write conflict',sorted(reads&set(writes)))
    # Conservative merge-wide physical check against unchanged labels and new moves.
    candidate=dict(s,objects=[writes.get(o['id'],o) for o in s['objects']])
    snapshot(candidate)
    cl=s['clearance_nm'];fixed=[{'id':o['id'],'layer':o['layer'],'box_nm':bbox(o)} for o in candidate['objects']]+s['obstacles']
    for k,o in writes.items():
        require(inside(bbox(o),inset(s['outline'],cl)),'outline violation',(k,))
        for a in fixed:
            require(a['id']==k or a['layer']!=o['layer'] or separated(bbox(o),a['box_nm'],cl),'merged obstacle collision',(k,a['id']))
    raw=encode(candidate)
    return {'status':'private-candidate-not-applied','base_sha':digest(s),'candidate_sha':rawsha(raw),'candidate':raw,'writes':sorted(writes),'write_count':len(writes),'leaf_count':len(receipts),'receipts':sorted(receipts,key=lambda a:a['request_id'])}

def export_scope(base_raw,request_id,target_ids,allowed_ops,halo_nm):
    """Parent tool: auto collect nearby context into a deterministic bounded packet."""
    s=decode(base_raw);objects=snapshot(s);uid(request_id)
    require(allowed_ops==['move-reference-text'],'unsupported operation')
    valid_int(halo_nm,0,50_000_000)
    require(type(target_ids) is list and 1<=len(target_ids)<=MAX_EDITS,'target count')
    for k in target_ids:uid(k);require(k in objects,'unknown target')
    require(len(set(target_ids))==len(target_ids),'duplicate target')
    boxes=[bbox(objects[k]) for k in target_ids];outline=inset(s['outline'],s['clearance_nm'])
    region=[max(outline[0],min(b[0] for b in boxes)-halo_nm),max(outline[1],min(b[1] for b in boxes)-halo_nm),min(outline[2],max(b[2] for b in boxes)+halo_nm),min(outline[3],max(b[3] for b in boxes)+halo_nm)]
    rect(region)
    reads=sorted(o['id'] for o in s['objects'] if o['id'] not in target_ids and not separated(region,bbox(o),s['clearance_nm']))
    scope={'request_id':request_id,'ids':sorted(target_ids),'read_ids':reads,'region':region}
    packet=issue(s,request_id,scope['ids'],scope['read_ids'],scope['region'])
    # scope is parent-held custody; packet is the ONLY worker artifact.
    return {'scope':scope,'packet':packet,'packet_sha':rawsha(packet),'bytes':len(packet),'objects':len(target_ids),'boundary_objects':len(reads),'obstacle_boxes':len(decode(packet)['obstacles'])}

def validate_merge(base_raw,offers):
    """Pure parent tool: no side effects, compact rejection, never auto-promote."""
    try: return merge(base_raw,offers)
    except Rejected as e:
        # Only internal constant reasons and validated parent-issued UUIDs.
        return {'status':'blocked','reason':str(e),'failure_ids':list(e.ids),'candidate':None,'writes':[]}
    except (ValueError,TypeError,KeyError,UnicodeError,RecursionError):
        return {'status':'blocked','reason':'invalid input','failure_ids':[],'candidate':None,'writes':[]}
