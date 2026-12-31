"""Strict ideal RC low-pass fixture; all values explicit integers in named SI scales."""
import hashlib,json,math
SCHEMA='rc-lowpass-intent-v1'
MAX_RECIPE=4096
MAX_SAMPLES=4096
class Rejected(ValueError):pass
def req(x,msg):
 if not x:raise Rejected(msg)
def keys(v,n):
 req(type(v)is dict and set(v)==set(n),'exact keys required')
def integer(x,lo,hi):
 req(type(x)is int and lo<=x<=hi,'bounded integer required');return x
def pairs(seq):
 d={}
 for k,v in seq:req(k not in d,'duplicate JSON key');d[k]=v
 return d
def reject(_):raise Rejected('nonfinite JSON')
def parse(raw):
 req(type(raw)is bytes and len(raw)<=MAX_RECIPE,'recipe byte cap')
 r=json.loads(raw.decode('utf8'),object_pairs_hook=pairs,parse_constant=reject)
 keys(r,('schema','resistance_ohm','capacitance_pf','source_uv','ac','transient','model_library'))
 req(r['schema']==SCHEMA and r['model_library'] is None,'unsupported model/library')
 R=integer(r['resistance_ohm'],100,100000);C=integer(r['capacitance_pf'],100,10000000);integer(r['source_uv'],100000,5000000)
 a=r['ac'];keys(a,('start_hz','stop_hz','points'));lo=integer(a['start_hz'],1,1000000);hi=integer(a['stop_hz'],2,10000000);req(hi>lo,'frequency ordering');integer(a['points'],3,128)
 t=r['transient'];keys(t,('rise_ns','step_ns','stop_ns'))
 rise=integer(t['rise_ns'],1000,10000000);step=integer(t['step_ns'],1000,10000000);stop=integer(t['stop_ns'],10000,100000000)
 # Integer bounds relative to tau, which is R*C picoseconds.
 tau_ps=R*C
 req(step*1000*20<=tau_ps and stop*1000>=3*tau_ps and rise<=stop//10 and stop<=1000*step,'unsupported transient resolution/span')
 req(rise*1000<=tau_ps//5,'ramp too slow for fixture')
 return r,hashlib.sha256(raw).hexdigest()
def numeric(x):return format(x,'.17g')
def circuit(r,transient=False):
 R=r['resistance_ohm'];C=r['capacitance_pf']*1e-12;V=r['source_uv']*1e-6
 if transient:
  t=r['transient'];rise=t['rise_ns']*1e-9;stop=t['stop_ns']*1e-9
  source=f'V1 in 0 PWL(0 0 {numeric(rise)} {numeric(V)} {numeric(stop)} {numeric(V)})'
 else:source=f'V1 in 0 DC {numeric(V)} AC 1'
 return ['Approved ideal RC fixture',source,f'R1 in out {R}',f'C1 out 0 {numeric(C)}','.end']
def commands(r):
 a=r['ac'];t=r['transient']
 return ('op',f"ac lin {a['points']} {a['start_hz']} {a['stop_hz']}",'tran '+numeric(t['step_ns']*1e-9)+' '+numeric(t['stop_ns']*1e-9)+' 0 '+numeric(t['step_ns']*1e-9))
def transfer(r,f):
 tau=r['resistance_ohm']*r['capacitance_pf']*1e-12
 return 1/(1+2j*math.pi*f*tau)
def expected_transient(r,t):
 tau=r['resistance_ohm']*r['capacitance_pf']*1e-12
 v=r['source_uv']*1e-6;tr=r['transient']['rise_ns']*1e-9
 at=lambda z:v*(z/tau+math.expm1(-z/tau))*tau/tr
 return at(t)if t<=tr else v+(at(tr)-v)*math.exp(-(t-tr)/tau)
def scalar(x):
 req(type(x) in (int,float) and math.isfinite(x),'nonfinite or nonnumeric simulator result');return float(x)
def verify(r,actual):
 keys(actual,('op_v','ac','transient'));v=r['source_uv']*1e-6;dc=abs(scalar(actual['op_v'])-v)
 ac=actual['ac'];req(type(ac)is list and len(ac)==r['ac']['points'],'exact AC sample count')
 count=r['ac']['points'];lo=r['ac']['start_hz'];hi=r['ac']['stop_hz'];ae=0;phase=0
 for i,a in enumerate(ac):
  req(type(a)is list and len(a)==3,'AC vector shape')
  f,re,im=map(scalar,a);want=lo+(hi-lo)*i/(count-1)
  req(abs(f-want)<=max(1e-6,abs(want)*1e-8),'AC frequency coordinate mismatch')
  expected=transfer(r,f);actual_z=complex(re,im);ae=max(ae,abs(actual_z-expected));phase=max(phase,abs(math.atan2(im,re)-math.atan2(expected.imag,expected.real)))
 transient=actual['transient'];req(type(transient)is list and 3<=len(transient)<=MAX_SAMPLES,'transient sample cap')
 stop=r['transient']['stop_ns']*1e-9;step=r['transient']['step_ns']*1e-9
 last=-1.;te=0
 for row in transient:
  req(type(row)is list and len(row)==2,'transient vector shape');t,vo=map(scalar,row)
  req(0<=t<=stop+1e-12 and t>last,'transient monotonic/span')
  if last>=0:req(t-last<=step*1.001+1e-12,'undersampled transient')
  last=t;te=max(te,abs(vo-expected_transient(r,t)))
 req(abs(transient[0][0])<=1e-12 and abs(last-stop)<=max(1e-12,stop*1e-8),'transient endpoints')
 req(dc<=max(1e-7,v*1e-6) and ae<=1e-5 and phase<=1e-4 and te<=max(1e-5,v*0.002),'analytic gate failed')
 return {'max_dc_abs_error_v':dc,'max_ac_complex_abs_error':ae,'max_ac_phase_error_rad':phase,'max_transient_abs_error_v':te,'ac_samples':len(ac),'transient_samples':len(transient),'analytic_cutoff_hz':1/(2*math.pi*r['resistance_ohm']*r['capacitance_pf']*1e-12),'pass':True}

