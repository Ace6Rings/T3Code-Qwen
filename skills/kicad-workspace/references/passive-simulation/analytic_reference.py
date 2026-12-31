"""Analytic-only educational references, NEVER a native simulator receipt."""
import argparse,hashlib,json,math,pathlib,re,sys
sys.dont_write_bytecode=True
import sim_intent as rc
HOME=pathlib.Path(__file__).resolve().parent
DIVIDER='passive-divider-intent-v1'
def parse_divider(raw):
 rc.req(type(raw)is bytes and len(raw)<=rc.MAX_RECIPE,'recipe byte cap')
 r=json.loads(raw.decode('utf8'),object_pairs_hook=rc.pairs,parse_constant=rc.reject)
 rc.keys(r,('schema','source_uv','r_top_ohm','r_bottom_ohm','model_library'))
 rc.req(r['schema']==DIVIDER and r['model_library'] is None,'unsupported models')
 rc.integer(r['source_uv'],100000,5000000);rc.integer(r['r_top_ohm'],100,1000000);rc.integer(r['r_bottom_ohm'],100,1000000)
 return r,hashlib.sha256(raw).hexdigest()
def divider(r):
 v=r['source_uv']*1e-6;up=r['r_top_ohm'];down=r['r_bottom_ohm']
 return {'vout_v':v*down/(up+down),'series_current_a':v/(up+down),'thevenin_resistance_ohm':up*down/(up+down)}
def divider_deck(r):
 return ['Approved ideal passive divider',f"V1 in 0 DC {rc.numeric(r['source_uv']*1e-6)}",f"R1 in out {r['r_top_ohm']}",f"R2 out 0 {r['r_bottom_ohm']}",'.end']
def verify_divider(r,actual):
 rc.keys(actual,('vout_v','series_current_a'));expected=divider(r)
 error={k:abs(rc.scalar(actual[k])-expected[k]) for k in actual}
 rc.req(error['vout_v']<=max(1e-7,abs(expected['vout_v'])*1e-6) and error['series_current_a']<=max(1e-10,abs(expected['series_current_a'])*1e-6),'divider analytic gate failed')
 return error
def reference(raw):
 rc.req(type(raw)is bytes and len(raw)<=rc.MAX_RECIPE,'recipe limit')
 first=json.loads(raw.decode('utf8'),object_pairs_hook=rc.pairs,parse_constant=rc.reject)
 rc.req(type(first)is dict,'recipe object required')
 if first.get('schema')==DIVIDER:
  r,d=parse_divider(raw);analytic=divider(r);decks={'op':divider_deck(r),'analyses':['op']}
 elif first.get('schema')==rc.SCHEMA:
  r,d=rc.parse(raw);tau=r['resistance_ohm']*r['capacitance_pf']*1e-12
  a=r['ac'];t=r['transient'];analytic={'dc_v':r['source_uv']*1e-6,'tau_seconds':tau,'cutoff_hz':1/(2*math.pi*tau),'expected_ac':[[f,z.real,z.imag] for f in (a['start_hz'],a['stop_hz'])for z in [rc.transfer(r,f)]],'expected_transient':[[x,rc.expected_transient(r,x)]for x in (0,t['rise_ns']*1e-9,t['stop_ns']*1e-9)]}
  decks={'dc_ac':rc.circuit(r),'transient':rc.circuit(r,True),'analyses':rc.commands(r)}
 else:raise rc.Rejected('unsupported analytic schema')
 return {'status':'ANALYTIC_REFERENCE_ONLY','native_verified':False,'recipe_sha256':d,'model_library':None,'analytic':analytic,'generated_decks_not_executed':decks}
def main():
 p=argparse.ArgumentParser();p.add_argument('recipe',type=pathlib.Path);a=p.parse_args()
 with a.recipe.open('rb')as f:raw=f.read(rc.MAX_RECIPE+1)
 print(json.dumps(reference(raw),sort_keys=True,allow_nan=False))
if __name__=='__main__':
 try:main()
 except Exception as ex:print('REJECTED',str(ex),file=sys.stderr);sys.exit(1)

