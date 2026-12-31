"""Official Debian 44.2 ngspice CLI, isolated fixed numeric passive fixture only."""
import argparse,hashlib,json,os,pathlib,re,resource,signal,subprocess,sys,time
sys.dont_write_bytecode=True
import sim_intent as rc
import analytic_reference as ar
import raw_parser as rp
HOME=pathlib.Path(__file__).resolve().parent
ENGINE=HOME/'official-apt'/'extracted'/'usr'/'bin'/'ngspice'
ENGINE_SHA='5854f6506e3e54e0553b687401a5d82aec82229c2c28a93b7eb37b6e079dda84'
PKG_SHA='4d76721dd91416055b1088cfc58626d4db47b91afda7c73258c0968ba6e4d24e'
RELEASE_SHA='bfacad4ca61899ce20d4a0d439f29339f66541561b67506364efb88e27dee870'
MEMORY=256*1024*1024
FILE_CAP=512*1024
WALL=15
TOTAL_WALL=30
SOURCE_PINS={'sim_intent.py':'989318795f20b2b9c7460ab2866e1341e54b96845871b168c673debbd961289f','analytic_reference.py':'5407be0d68eb01b41e22b79282bf40ad25f4a961ae447a694254af2d0aab2012','raw_parser.py':'da87a68e72bb8fefa40dfdb32e07fd79770a7e442b0b090c5dae3bdf2f99eb69'}
def req(v,m):
 if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def pins():
 p=HOME/'official-apt'
 for f,h in [(ENGINE,ENGINE_SHA),(p/'download'/'ngspice_44.2+ds-1_amd64.deb',PKG_SHA),(p/'lists'/'deb.debian.org_debian_dists_trixie_InRelease',RELEASE_SHA)]:
  req(f.resolve()==f.absolute() and sha(f.read_bytes())==h,'official package/binary/inrelease pin mismatch')
 for name,h in SOURCE_PINS.items():req(sha((HOME/name).read_bytes())==h,'reviewed source SHA mismatch')
def limits():
 resource.setrlimit(resource.RLIMIT_AS,(MEMORY,MEMORY));resource.setrlimit(resource.RLIMIT_CPU,(10,10));resource.setrlimit(resource.RLIMIT_FSIZE,(FILE_CAP,FILE_CAP));resource.setrlimit(resource.RLIMIT_CORE,(0,0));resource.setrlimit(resource.RLIMIT_NOFILE,(32,32))
def run_cmd(args,out,env,stage,deadline):
 pins();log=out/(stage+'.log')
 with log.open('xb')as f:
  proc=subprocess.Popen([str(ENGINE),*args],cwd=out,env=env,stdin=subprocess.DEVNULL,stdout=f,stderr=subprocess.STDOUT,shell=False,start_new_session=True,preexec_fn=limits)
  try:code=proc.wait(timeout=max(0.001,min(WALL,deadline-time.perf_counter())))
  except subprocess.TimeoutExpired:
   os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=5);raise RuntimeError(stage+' timeout')
 req(code==0 and log.stat().st_size<FILE_CAP,stage+' native failed exit '+str(code))
 data=log.read_bytes();warnings=[line.strip() for line in data.splitlines() if re.match(rb'(?i)\s*(?:error|fatal|warning)\s*[:!]',line)]
 if stage!='version':req(warnings==[b"Warning: can't find the initialization file spinit."],stage+' native diagnostics or missing isolation evidence')
 else:req(not warnings,'version native diagnostic')
 pins()
 return data
def put(path,value):
 with path.open('x',encoding='utf8')as f:json.dump(value,f,indent=2,sort_keys=True,allow_nan=False)
def circuit_deck(lines,analysis,saves):
 # No caller text, names or SPICE syntax beyond verified fixed generator.
 return '\n'.join([*lines[:-1],'.'+analysis,'.save '+' '.join(saves),'.end',''])
def main():
 p=argparse.ArgumentParser();p.add_argument('recipe',type=pathlib.Path);p.add_argument('--name',required=True);p.add_argument('--engine',required=True,choices=['debian-ngspice-44.2']);a=p.parse_args()
 req(re.fullmatch('[A-Za-z0-9][A-Za-z0-9_-]{0,39}',a.name)is not None,'output basename')
 with a.recipe.open('rb')as f:raw=f.read(rc.MAX_RECIPE+1)
 rc.req(len(raw)<=rc.MAX_RECIPE,'recipe limit');first=json.loads(raw.decode('utf8'),object_pairs_hook=rc.pairs,parse_constant=rc.reject);rc.req(type(first)is dict,'recipe object')
 if first.get('schema')==rc.SCHEMA:
  r,digest=rc.parse(raw);op,ac,tran=rc.commands(r)
  decks={'op':circuit_deck(rc.circuit(r),op,['v(out)']),'ac':circuit_deck(rc.circuit(r),ac,['v(out)']),'tran':circuit_deck(rc.circuit(r,True),tran,['v(out)'])}
 elif first.get('schema')==ar.DIVIDER:
  r,digest=ar.parse_divider(raw);decks={'op':circuit_deck(ar.divider_deck(r),'op',['v(out)','i(v1)'])}
 else:raise RuntimeError('unsupported fixture')
 root=HOME/'cli-runs';root.mkdir(exist_ok=True);req(not root.is_symlink(),'output redirect');out=root/a.name;out.mkdir(exist_ok=False)
 start=time.perf_counter();deadline=start+TOTAL_WALL
 try:
  (out/'recipe.raw.json').write_bytes(raw);scripts=out/'empty-scripts';scripts.mkdir();lib=out/'empty-lib';lib.mkdir();home=out/'empty-home';home.mkdir()
  env={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C','HOME':str(home),'TMPDIR':str(out),'SPICE_SCRIPTS':str(scripts),'SPICE_LIB_DIR':str(lib),'SPICE_ASCIIRAWFILE':'1','OMP_NUM_THREADS':'1','TERM':'dumb'}
  data=run_cmd(['-n','--version'],out,env,'version',deadline)
  match=re.search(rb'ngspice[- ](?:version\s*)?([0-9]+(?:\.[0-9]+)*)',data,re.I);req(match is not None,'native version unavailable');version=match.group(1).decode();req(version=='44.2','native version mismatch')
  for stage,deck in decks.items():
   (out/(stage+'.cir')).write_bytes(deck.encode('ascii'));req((out/(stage+'.cir')).read_bytes()==deck.encode('ascii'),'generated deck snapshot mismatch')
   run_cmd(['-n','-b','-r',stage+'.raw',stage+'.cir'],out,env,stage,deadline)
   req((out/(stage+'.raw')).stat().st_size<FILE_CAP,'raw file size cap');req((out/(stage+'.cir')).read_bytes()==deck.encode('ascii'),'generated deck changed')
  req(not list(scripts.iterdir()) and not list(lib.iterdir()) and not list(home.iterdir()),'unexpected startup directories changed')
  raw_files={s:(out/(s+'.raw')).read_bytes()for s in decks}
  if r['schema']==rc.SCHEMA:
   actual=rp.rc_actual(raw_files['op'],raw_files['ac'],raw_files['tran'],r['ac']['points']);analytics=rc.verify(r,actual)
  else:
   actual=rp.divider_actual(raw_files['op']);analytics=ar.verify_divider(r,actual);analytics.update({'pass':True,'expected':ar.divider(r)})
  put(out/'actual.json',actual);pins()
  artifacts={n:sha((out/n).read_bytes())for n in ['recipe.raw.json','actual.json',*[s+'.cir'for s in decks],*[s+'.raw'for s in decks]]}
  req(artifacts['recipe.raw.json']==digest and all(artifacts[s+'.raw']==sha(b)for s,b in raw_files.items()) and all(artifacts[s+'.cir']==sha(deck.encode('ascii'))for s,deck in decks.items()),'recipe/raw snapshot changed')
  result={'status':'VERIFIED_IDEAL_PASSIVE_FIXTURE_ONLY','engine':'debian-ngspice-cli','engine_version':version,'engine_sha256':ENGINE_SHA,'package_version':'44.2+ds-1','package_sha256':PKG_SHA,'signed_inrelease_sha256':RELEASE_SHA,'recipe_sha256':digest,'model_library':None,'source_sha256':SOURCE_PINS,'analytic':analytics,'startup_isolation':{'user_init_disabled_flag':'-n','system_init_search':'fresh empty SPICE_SCRIPTS and SPICE_LIB_DIR','required_native_warning':"Warning: can't find the initialization file spinit.",'other_diagnostics':0},'native_limits':{'memory_bytes':MEMORY,'cpu_seconds_per_process':10,'wall_seconds_per_process':WALL,'total_wall_seconds':TOTAL_WALL,'output_file_bytes':FILE_CAP,'samples_per_plot':rc.MAX_SAMPLES},'wall_seconds':time.perf_counter()-start,'artifacts':artifacts}
  req(time.perf_counter()<=deadline,'total time cap')
  put(out/'result.pending',result);os.replace(out/'result.pending',out/'result.json')
 except Exception as ex:put(out/'failed.json',{'status':'BLOCKED_NOT_VERIFIED','reason':str(ex),'recipe_sha256':digest});raise
 print(json.dumps(result,sort_keys=True))
if __name__=='__main__':
 try:main()
 except Exception as ex:print('REJECTED',str(ex),file=sys.stderr);sys.exit(1)

