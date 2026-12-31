import copy,subprocess,sys,unittest
from cli import *
from test_semantic import fixture,A,B,R,S,offer
class CLI(unittest.TestCase):
    def call(self,d):
        r=subprocess.run([sys.executable,'-B','cli.py'],input=encode(d),capture_output=True,timeout=3)
        self.assertFalse(r.stderr);return r.returncode,decode(r.stdout)
    def test_export_deterministic(self):
        d={'op':'export','base_b64':pack(encode(fixture())),'request_id':R,'target_ids':[A],'allowed_ops':['move-reference-text'],'halo_nm':8000}
        code,a=self.call(d);self.assertEqual(code,0);self.assertNotIn('packet',a);self.assertEqual(self.call(d),(code,a))
    def test_merge_two(self):
        s=fixture();items=[]
        for o in (offer(s,R,[A],{A:(11000,12000)}),offer(s,S,[B],{B:(81000,82000)})):
            items.append({'scope':o['scope'],'packet_b64':pack(o['packet']),'response_b64':pack(o['response'])})
        d={'op':'merge','base_b64':pack(encode(s)),'offers':items}
        code,a=self.call(d);self.assertEqual(code,0);self.assertEqual(a['write_count'],2);self.assertEqual(a['status'],'private-candidate-not-applied');self.assertNotIn('candidate',a)
        self.assertEqual(len(decode(unpack(a['candidate_b64']))['objects']),3)
        d['offers'].append(copy.deepcopy(d['offers'][0]));code,a=self.call(d);self.assertEqual(code,1);self.assertIsNone(a['candidate'])
    def test_invalid(self):
        for b in ('not base64','eA==\n','eA'):
            code,a=self.call({'op':'merge','base_b64':b,'offers':[]});self.assertEqual(code,1);self.assertIsNone(a['candidate'])
    def test_preflight_missing_or_fabricated_parameters(self):
        valid={'op':'export','base_b64':pack(encode(fixture())),'request_id':R,'target_ids':[A],'allowed_ops':['move-reference-text'],'halo_nm':8000}
        bad=[]
        for key in ('target_ids','halo_nm','allowed_ops','request_id'):
            d=dict(valid);d.pop(key);bad.append(d)
        bad.extend([dict(valid,target_ids=['J8']),dict(valid,target_ids=[S]),dict(valid,pad='1'),dict(valid,port='1'),dict(valid,halo_nm=True),dict(valid,allowed_ops=['route-net'])])
        for d in bad:
            code,result=self.call(d);self.assertEqual(code,1);self.assertIsNone(result['candidate']);self.assertNotIn('packet_b64',result)
    def test_oversize(self):
        r=subprocess.run([sys.executable,'-B','cli.py'],input=b'X'*(MAX_BYTES+1),capture_output=True,timeout=3);self.assertEqual(r.returncode,1);self.assertIsNone(decode(r.stdout)['candidate'])
if __name__=='__main__':unittest.main()
