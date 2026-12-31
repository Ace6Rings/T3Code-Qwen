import copy,json,math,pathlib,unittest,sys
sys.dont_write_bytecode=True
import sim_intent as rc
import analytic_reference as ar
ROOT=pathlib.Path(__file__).resolve().parent
class Checks(unittest.TestCase):
 def setUp(self):
  self.r=json.loads((ROOT/'recipe-rc.json').read_text());self.d=json.loads((ROOT/'recipe-divider.json').read_text())
 def parse(self,x):return rc.parse(json.dumps(x).encode())[0]
 def bad(self,change):
  r=copy.deepcopy(self.r);change(r)
  with self.assertRaises((ValueError,TypeError)):self.parse(r)
 def test_valid_rc(self):self.assertEqual(self.parse(self.r),self.r)
 def test_valid_divider(self):self.assertEqual(ar.parse_divider(json.dumps(self.d).encode())[0],self.d)
 def test_no_native_claim(self):
  for name in ['recipe-rc.json','recipe-divider.json']:
   x=ar.reference((ROOT/name).read_bytes());self.assertFalse(x['native_verified']);self.assertEqual(x['status'],'ANALYTIC_REFERENCE_ONLY')
 def test_arbitrary_control(self):self.bad(lambda r:r.update({'control':'shell arbitrary'}))
 def test_arbitrary_include(self):self.bad(lambda r:r.update({'include':'../anything'}))
 def test_unknown_model(self):self.bad(lambda r:r.update(model_library='custom'))
 def test_injection_value(self):self.bad(lambda r:r.update(resistance_ohm='1k\\n.control'))
 def test_bool_numeric(self):self.bad(lambda r:r.update(source_uv=True))
 def test_float_numeric(self):self.bad(lambda r:r.update(resistance_ohm=1000.0))
 def test_freq_order(self):self.bad(lambda r:r['ac'].update(stop_hz=1))
 def test_point_cap(self):self.bad(lambda r:r['ac'].update(points=129))
 def test_transient_resolution(self):self.bad(lambda r:r['transient'].update(step_ns=1000000))
 def test_transient_span(self):self.bad(lambda r:r['transient'].update(stop_ns=50000))
 def test_duplicate(self):
  with self.assertRaises(ValueError):rc.parse(b'{"schema":"a","schema":"b"}')
 def test_too_large(self):
  with self.assertRaises(ValueError):rc.parse(b' '*4097)
 def test_nonfinite(self):
  with self.assertRaises(ValueError):rc.parse(b'{"resistance_ohm":NaN}')
 def test_fixed_deck(self):
  for transient in (False,True):
   lines=rc.circuit(self.r,transient);self.assertEqual(len(lines),5);self.assertEqual(lines[-1],'.end')
   self.assertFalse(any('.control'in a or '.include'in a or 'shell'in a for a in lines))
 def test_divider_kcl_independent(self):
  a=ar.divider(self.d);v=self.d['source_uv']/1e6
  top=(v-a['vout_v'])/self.d['r_top_ohm'];bottom=a['vout_v']/self.d['r_bottom_ohm']
  self.assertAlmostEqual(top,bottom,places=12);self.assertAlmostEqual(a['series_current_a'],bottom,places=12)
  self.assertLess(ar.verify_divider(self.d,{'vout_v':a['vout_v'],'series_current_a':bottom})['series_current_a'],1e-15)
  with self.assertRaises(ValueError):ar.verify_divider(self.d,{'vout_v':a['vout_v']+0.1,'series_current_a':bottom})
 def test_rc_frequency_kcl_independent(self):
  r=self.r;R=r['resistance_ohm'];C=r['capacitance_pf']*1e-12
  for f in (10,100,1000,10000):
   v=rc.transfer(r,f);self.assertLess(abs((1-v)/R-(2j*math.pi*f*C*v)),1e-12)
 def test_rc_transient_independent_rk4(self):
  r=self.r;tau=r['resistance_ohm']*r['capacitance_pf']*1e-12;rise=r['transient']['rise_ns']*1e-9;v=r['source_uv']*1e-6;h=rise/20; x=0.;t=0.;err=0.
  def slope(t,x):return (v*min(1.,max(0.,t/rise))-x)/tau
  for i in range(10000):
   k1=slope(t,x);k2=slope(t+h/2,x+h*k1/2);k3=slope(t+h/2,x+h*k2/2);k4=slope(t+h,x+h*k3);x+=h*(k1+2*k2+2*k3+k4)/6;t+=h
   err=max(err,abs(x-rc.expected_transient(r,t)))
  self.assertLess(err,1e-7)
 def synthetic(self):
  # Test ONLY: independent numerical synthetic gate fixture, NOT native evidence.
  r=self.r;a=r['ac'];t=r['transient'];freq=[a['start_hz']+(a['stop_hz']-a['start_hz'])*i/(a['points']-1)for i in range(a['points'])]
  n=round(t['stop_ns']/t['step_ns']);times=[t['stop_ns']*1e-9*i/n for i in range(n+1)]
  return {'op_v':r['source_uv']*1e-6,'ac':[[f,z.real,z.imag]for f in freq for z in [rc.transfer(r,f)]],'transient':[[x,rc.expected_transient(r,x)]for x in times]}
 def test_expected_vector_gate_synthetic(self):self.assertTrue(rc.verify(self.r,self.synthetic())['pass'])
 def test_bad_native_values_gate(self):
  v=self.synthetic();v['ac'][4][1]+=0.1
  with self.assertRaises(ValueError):rc.verify(self.r,v)
 def test_missing_native_samples_gate(self):
  v=self.synthetic();v['transient'].pop()
  with self.assertRaises(ValueError):rc.verify(self.r,v)
 def test_bad_native_scale_gate(self):
  v=self.synthetic();v['ac'][1][0]=v['ac'][0][0]
  with self.assertRaises(ValueError):rc.verify(self.r,v)
 def test_wrong_native_receipt_gate(self):
  v=self.synthetic();v['op_v']=True
  with self.assertRaises(ValueError):rc.verify(self.r,v)
if __name__=='__main__':unittest.main(verbosity=2)

