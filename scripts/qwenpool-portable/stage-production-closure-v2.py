"""Source-only physical runtime closure staging from the reviewed T3 lock. No scripts or package install."""
import collections, hashlib, json, pathlib, re, shutil, stat, sys
import yaml

BASE_LOCK='dc75af18ece29f52e6525701804bebfeb90b233c0fafeaa4fa31bd8f23edefe4'
ROOTS={
 'desktop': ['@clerk/electron-passkeys','@crowecawcaw/xa11y','@napi-rs/keyring','electron-webauthn','ffi-rs','koffi','playwright-core'],
 'server': ['@breezystack/lamejs','@cursor/sdk','@ff-labs/fff-node','ffi-rs','koffi','node-pty','onnxruntime-node','playwright-core','speech-rule-engine','transcribe-cpp','undici','zod'],
}

def digest(p):
 with p.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()

def regular(p):
 st=p.lstat(); return stat.S_ISREG(st.st_mode) and not getattr(st,'st_file_attributes',0)&0x400

def directory(p):
 st=p.lstat(); return stat.S_ISDIR(st.st_mode) and not getattr(st,'st_file_attributes',0)&0x400

def main(stage,out):
 stage=stage.resolve(); lock=stage/'pnpm-lock.yaml'; assert digest(lock)==BASE_LOCK
 docs=list(yaml.safe_load_all(lock.read_text(encoding='utf8'))); d=docs[1]; sn=d['snapshots']; pk=d['packages']; imp=d['importers']; store=(stage/'node_modules/.pnpm').resolve()
 assert not out.exists(); out.mkdir()
 all_results={}
 for lane,roots in ROOTS.items():
  todo=collections.deque((n,imp['apps/'+lane]['dependencies'][n]['version'],stage/'apps'/lane/'node_modules'/n,False) for n in roots)
  seen={}; excluded=[]; meta_rows=[]
  while todo:
   n,v,src,optional=todo.popleft(); key=n+'@'+v; meta=pk[key.split('(',1)[0]]; assert meta.get('resolution',{}).get('integrity','').startswith('sha512-'),key
   if ('os' in meta and 'win32' not in meta['os']) or ('cpu' in meta and 'x64' not in meta['cpu']):
    assert optional,key; excluded.append(key);continue
   real=src.resolve(strict=True); assert real.is_relative_to(store) and directory(real),key
   j=json.loads((real/'package.json').read_text(encoding='utf8')); assert j['name']==n and j['version']==v.split('(',1)[0],key
   if n in seen:
    assert seen[n][0]==key and seen[n][1]==real,('ambiguous snapshot',n);continue
   seen[n]=(key,real,meta['resolution']['integrity'])
   container=next(p for p in real.parents if p.name=='node_modules'); assert container.is_relative_to(store)
   for field in ('dependencies','optionalDependencies'):
    for child,version in sn[key].get(field,{}).items():
     todo.append((child,version,container/child,field=='optionalDependencies'))
  if lane=='server': assert seen['@ff-labs/fff-bin-win32-x64'][0]=='@ff-labs/fff-bin-win32-x64@0.11.0'
  assert len(seen)==(15 if lane=='desktop' else 40), (lane,len(seen))
  root=out/lane/'node_modules'; root.mkdir(parents=True)
  total=0; file_count=0
  for n,(key,source,sri) in sorted(seen.items()):
   assert re.fullmatch(r'(?:@[a-z0-9._-]+/)?[a-z0-9._-]+',n),n
   dest=root/n; dest.mkdir(parents=True,exist_ok=False); files=[]
   for p in sorted(source.rglob('*')):
    rel=p.relative_to(source)
    if 'node_modules' in rel.parts:
     # pnpm generates local .bin wrappers with original install paths; do not package them.
     # Any real nested dependency tree or unfamiliar nested path stops the stage.
     assert rel.parts[0]=='node_modules' and (len(rel.parts)==1 or rel.parts[1]=='.bin'),(n,str(rel))
     assert p.resolve().is_relative_to(source) and (directory(p) or regular(p)),(n,str(rel))
     continue
    assert p.resolve().is_relative_to(source), (n,str(rel)); q=dest/rel
    if directory(p):q.mkdir(exist_ok=False,parents=True);continue
    assert regular(p),(n,str(rel)); q.parent.mkdir(parents=True,exist_ok=True)
    with p.open('rb') as a,q.open('xb') as b:shutil.copyfileobj(a,b,1024*1024)
    h=digest(p); assert digest(q)==h; size=q.stat().st_size; total+=size; file_count+=1
    assert total<=3*1024**3 and file_count<=50000,'bounded staging limit'
    files.append({'path':rel.as_posix(),'bytes':size,'sha256':h})
   meta_rows.append({'snapshot':key,'sri':sri,'files':files})
  all_results[lane]={'snapshots':meta_rows,'excluded_platform':sorted(set(excluded)),'files':file_count,'bytes':total}
  print(lane,len(seen),'packages',file_count,'files',total,'bytes, physical verified, no scripts')
 (out/'closure-manifest.json').write_text(json.dumps({'status':'offline physical closure candidate; runtime not qualified','original_lock_sha256':BASE_LOCK,'lanes':all_results},indent=2),encoding='utf8')
if __name__=='__main__':main(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]))