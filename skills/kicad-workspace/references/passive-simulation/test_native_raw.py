import hashlib,json,pathlib,unittest,sys
sys.dont_write_bytecode=True
import raw_parser as p,sim_intent as rc,analytic_reference as ar
ROOT=pathlib.Path(__file__).resolve().parent
RC=ROOT/'cli-runs'/'qualified-rc';DIV=ROOT/'cli-runs'/'qualified-divider'
@unittest.skipUnless((RC/'result.json').is_file() and (DIV/'result.json').is_file(), 'qualified native fixtures not included; explicit manual replay required')
class RawTests(unittest.TestCase):
 def setUp(self):
  self.op=(RC/'op.raw').read_bytes();self.ac=(RC/'ac.raw').read_bytes();self.tran=(RC/'tran.raw').read_bytes()
  self.recipe=rc.parse((ROOT/'recipe-rc.json').read_bytes())[0]
 def checked(self,op=None,ac=None,tran=None):
  actual=p.rc_actual(self.op if op is None else op,self.ac if ac is None else ac,self.tran if tran is None else tran,self.recipe['ac']['points'])
  return rc.verify(self.recipe,actual)
 def bad(self,stage,value):
  with self.assertRaises(ValueError):self.checked(**{stage:value})
 def test_actual_rc(self):
  x=self.checked();self.assertTrue(x['pass']);self.assertEqual((x['ac_samples'],x['transient_samples']),(51,267))
 def test_actual_divider(self):
  r=ar.parse_divider((ROOT/'recipe-divider.json').read_bytes())[0];v=p.divider_actual((DIV/'op.raw').read_bytes())
  self.assertEqual(v,{'vout_v':2.2,'series_current_a':0.0011});self.assertLess(ar.verify_divider(r,v)['series_current_a'],1e-15)
 def test_extra_plot(self):self.bad('op',self.op+self.op)
 def test_wrong_plot(self):self.bad('op',self.op.replace(b'Operating Point',b'AC Analysis'))
 def test_wrong_version(self):self.bad('op',self.op.replace(b'ngspice-44.2',b'ngspice-99'))
 def test_wrong_vector(self):self.bad('ac',self.ac.replace(b'v(out)',b'v(in)'))
 def test_wrong_type(self):self.bad('op',self.op.replace(b'voltage',b'current'))
 def test_missing_sample(self):self.bad('tran',b'\n'.join(self.tran.splitlines()[:-1])+b'\n')
 def test_point_count(self):self.bad('ac',self.ac.replace(b'No. Points: 51',b'No. Points: 52'))
 def test_duplicate_index(self):self.bad('ac',self.ac.replace(b'\n1\t\t',b'\n0\t\t',1))
 def test_nonfinite(self):self.bad('op',self.op.replace(b'1.000000000000000e+00',b'NaN'))
 def test_value_wrong(self):self.bad('op',self.op.replace(b'1.000000000000000e+00',b'2.000000000000000e+00'))
 def test_extra_data(self):self.bad('tran',self.tran+b'99 1\n')
 def test_raw_cap(self):self.bad('op',self.op+b' '*p.MAX_RAW)
 def test_all_receipt_hashes(self):
  for root in (RC,DIV):
   r=json.loads((root/'result.json').read_bytes());self.assertEqual(r['status'],'VERIFIED_IDEAL_PASSIVE_FIXTURE_ONLY');self.assertTrue(r['analytic']['pass'])
   self.assertFalse((root/'failed.json').exists()or(root/'result.pending').exists())
   for file,digest in r['artifacts'].items():self.assertEqual(hashlib.sha256((root/file).read_bytes()).hexdigest(),digest)
   for sub in ('empty-scripts','empty-lib','empty-home'):self.assertEqual(list((root/sub).iterdir()),[])
if __name__=='__main__':unittest.main(verbosity=2)

