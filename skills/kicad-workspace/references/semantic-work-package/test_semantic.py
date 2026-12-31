import copy,json,unittest,uuid
from semantic import *
A,B,C,O,R,S=[str(uuid.UUID(int=i)) for i in range(1,7)]
def fixture():
    def obj(i,x,y,fixed=False):
        return {'id':i,'kind':'footprint-reference-text','layer':'F.SilkS','fixed':fixed,'x_nm':x,'y_nm':y,'extent_nm':[-500,-100,500,100]}
    return {'version':'silk-snapshot-v1','native_sha':'a'*64,'rules_sha':'b'*64,'outline':[0,0,100000,100000],'clearance_nm':100,'objects':[obj(A,10000,10000),obj(B,80000,80000),obj(C,50000,50000,True)],'obstacles':[{'id':O,'layer':'F.SilkS','box_nm':[14000,9000,16000,11000]}]}
def offer(s,rid,ids,coords,halo=8000):
    x=export_scope(encode(s),rid,ids,['move-reference-text'],halo)
    p=decode(x['packet'])
    response={'version':'silk-moves-v1','request_id':rid,'packet_sha':x['packet_sha'],'moves':[{'id':e['id'],'before_sha':e['before_sha'],'x_nm':coords[e['id']][0],'y_nm':coords[e['id']][1]} for e in p['edits']]}
    return {'scope':x['scope'],'packet':x['packet'],'response':encode(response)}
class Tests(unittest.TestCase):
    def setUp(self):self.s=fixture();self.raw=encode(self.s);self.a=offer(self.s,R,[A],{A:(11000,12000)});self.b=offer(self.s,S,[B],{B:(81000,82000)})
    def mutate(self,field,value):
        q=copy.deepcopy(self.a);d=decode(q['response']);d[field]=value;q['response']=encode(d);return q
    def move_mutate(self,key,value):
        q=copy.deepcopy(self.a);d=decode(q['response']);d['moves'][0][key]=value;q['response']=encode(d);return q
    def blocked(self,*offers,raw=None):
        out=validate_merge(self.raw if raw is None else raw,list(offers));self.assertEqual(out['status'],'blocked');self.assertIsNone(out['candidate']);self.assertEqual(out['writes'],[])
    def test_export_determinism(self):
        self.assertEqual(self.a,offer(self.s,R,[A],{A:(11000,12000)}))
        p=decode(self.a['packet']);self.assertNotIn(B,repr(p));self.assertNotIn(C,repr(p));self.assertNotIn('native_sha',p);self.assertEqual(len(p['obstacles']),1)
    def test_disjoint_order_independent(self):
        left=merge(self.raw,[self.a,self.b]);right=merge(self.raw,[self.b,self.a])
        self.assertEqual(left,right);self.assertEqual(left['writes'],[A,B]);self.assertEqual(rawsha(left['candidate']),left['candidate_sha']);self.assertEqual(decode(self.raw),self.s)
        new=decode(left['candidate']);self.assertEqual(new['objects'][2],self.s['objects'][2]);self.assertEqual(new['obstacles'],self.s['obstacles'])
    def test_duplicate_request(self):self.blocked(self.a,self.a)
    def test_duplicate_write(self):self.blocked(self.a,offer(self.s,S,[A],{A:(12000,12000)}))
    def test_scope_drift(self):
        q=copy.deepcopy(self.a);q['scope']['region'][2]+=1;self.blocked(q)
    def test_packet_drift(self):
        q=copy.deepcopy(self.a);q['packet']+=b' ';self.blocked(q)
    def test_native_revision_drift(self):
        s=copy.deepcopy(self.s);s['native_sha']='c'*64;self.blocked(self.a,raw=encode(s))
    def test_rule_revision_drift(self):
        s=copy.deepcopy(self.s);s['rules_sha']='c'*64;self.blocked(self.a,raw=encode(s))
    def test_stale_other_object(self):
        s=copy.deepcopy(self.s);s['objects'][1]['y_nm']+=1;self.blocked(self.a,raw=encode(s))
    def test_incorrect_response_binding(self):self.blocked(self.mutate('packet_sha','a'*64));self.blocked(self.mutate('request_id',S))
    def test_extra_fields_disallowed(self):self.blocked(self.mutate('board_path','foo'));self.blocked(self.move_mutate('rotation',0))
    def test_unknown_write(self):self.blocked(self.move_mutate('id',B));self.blocked(self.move_mutate('id',C))
    def test_stale_field(self):self.blocked(self.move_mutate('before_sha',{'x_nm':'0'*64,'y_nm':'0'*64}))
    def test_bad_integer(self):
        for x in (True,1.0,'11000',10**12,None):self.blocked(self.move_mutate('x_nm',x))
    def test_no_op(self):self.blocked(offer(self.s,R,[A],{A:(10000,10000)}))
    def test_region_violation(self):self.blocked(self.move_mutate('x_nm',30000))
    def test_obstacle_collision(self):self.blocked(offer(self.s,R,[A],{A:(15000,10000)}))
    def test_clearance_equality_rejected(self):self.blocked(offer(self.s,R,[A],{A:(13400,10000)}))
    def test_missing_write(self):self.blocked(self.mutate('moves',[]))
    def test_duplicate_move(self):
        m=decode(self.a['response'])['moves'];self.blocked(self.mutate('moves',m+m))
    def test_duplicate_json_key(self):
        q=copy.deepcopy(self.a);q['response']=q['response'].replace(b'"version":',b'"version":"silk-moves-v1","version":');self.blocked(q)
    def test_bad_encoding(self):
        for raw in (b'\xff',b'{}\n---',b'x'*(MAX_BYTES+1),b'{"x":NaN}'):
            q=copy.deepcopy(self.a);q['response']=raw;self.blocked(q)
    def test_read_write_conflict(self):
        s=copy.deepcopy(self.s);s['objects'][1]['x_nm']=20000;s['objects'][1]['y_nm']=10000
        a=offer(s,R,[A],{A:(8000,12000)},halo=12000);b=offer(s,S,[B],{B:(22000,12000)},halo=12000)
        self.assertIn(B,a['scope']['read_ids']);self.blocked(a,b,raw=encode(s))
    def test_merge_collision_disjoint_reads(self):
        s=copy.deepcopy(self.s);s['objects'][1]['x_nm']=30000;s['objects'][1]['y_nm']=10000;s['obstacles']=[]
        a=offer(s,R,[A],{A:(20000,10000)},halo=11000);b=offer(s,S,[B],{B:(20000,10000)},halo=11000)
        self.assertEqual(a['scope']['read_ids'],[]);self.assertEqual(b['scope']['read_ids'],[]);self.blocked(a,b,raw=encode(s))
    def test_fixed_and_unknown_targets(self):
        for ids in ([C],[O],[A,A],[]):
            with self.assertRaises(ValueError):export_scope(self.raw,R,ids,['move-reference-text'],1000)
    def test_scope_bounds(self):
        for halo in (True,-1,50_000_001):
            with self.assertRaises(ValueError):export_scope(self.raw,R,[A],['move-reference-text'],halo)
        with self.assertRaises(ValueError):export_scope(self.raw,R,[A],['move-footprint'],1000)
    def test_atomic_rollback(self):
        old=self.raw;bad=copy.deepcopy(self.b);bad['response']=b'nope';self.blocked(self.a,bad);self.assertEqual(old,self.raw);self.assertEqual(self.s,decode(self.raw))
    def test_source_shape(self):
        for key,value in [('clearance_nm',True),('outline',[2,0,1,1]),('objects',self.s['objects']*100)]:
            s=dict(self.s,**{key:value})
            with self.assertRaises(ValueError):snapshot(s)
    def test_outline_clearance(self):
        s=copy.deepcopy(self.s);s['objects'][0]['x_nm']=600
        p=offer(s,R,[A],{A:(599,10000)},halo=1000)
        self.blocked(p,raw=encode(s))
    def test_failure_ids(self):
        x=validate_merge(self.raw,[self.move_mutate('x_nm',30000)])
        self.assertEqual(x['failure_ids'],[R,A]);self.assertEqual(x['reason'],'region violation')
    def test_duplicate_uuid(self):
        s=copy.deepcopy(self.s);s['objects'][1]['id']=A
        with self.assertRaises(ValueError):snapshot(s)
if __name__=='__main__':unittest.main()
