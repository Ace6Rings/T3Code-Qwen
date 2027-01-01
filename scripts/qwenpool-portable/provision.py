# SPDX-License-Identifier: AGPL-3.0-only
# Author/Maintainer: Ace6Rings (AI-assisted development)
"""Standalone QwenPool portable profile provisioning; no launch or credential import."""
import argparse,hashlib,json,os,pathlib,stat,tempfile
from private_acl import windows_private_acl
HERE=pathlib.Path(__file__).resolve().parent
SOURCE=HERE.parent.parent
MANIFEST_SHA='a06f4c5438f6e92f8994822722bdb04d10d015db881320e9060a5ca51cebbbeb'
DIRS=('electron','appdata','localappdata','t3home','provider-home','workspace','skills','opencode','xdg-config','xdg-data','xdg-cache','temp','bin')
MARKER=b'{"schema":1,"mode":"qwenpool-portable"}\n'
def plain(p,kind):
    s=p.lstat()
    if p.is_symlink() or getattr(s,'st_file_attributes',0)&0x400 or not (stat.S_ISDIR(s.st_mode) if kind=='dir' else stat.S_ISREG(s.st_mode)):
        raise ValueError('Redirected or nonordinary profile path.')
    return s
def safe_relative(name):
    if type(name)is not str or not name or '\\' in name or ':' in name or any(x in ('','.','..') for x in name.split('/')):
        raise ValueError('Invalid manifest path.')
    return pathlib.Path(*name.split('/'))
def read_manifest():
    raw=(HERE/'skill-manifest.json').read_bytes()
    if hashlib.sha256(raw).hexdigest()!=MANIFEST_SHA:raise ValueError('Manifest digest mismatch.')
    doc=json.loads(raw)
    if doc.get('schema')!=1 or doc.get('autoEnableCaller') is not False:raise ValueError('Unknown profile manifest.')
    return doc
def verified_bytes(row,source):
    p=source/safe_relative(row['source'])
    for q in (p.parent,*p.parent.parents):plain(q,'dir')
    if plain(p,'file').st_size!=row['size'] or not 0<=row['size']<=1024**2:raise ValueError('Invalid asset size.')
    data=p.read_bytes()
    if len(data)!=row['size'] or hashlib.sha256(data).hexdigest()!=row['sha256']:raise ValueError('Asset digest mismatch.')
    return data
def provision(root,*,source,doc,acl,confirm):
    if confirm is not True:raise ValueError('Explicit fresh profile creation required.')
    root=pathlib.Path(root);parent=root.parent
    if not root.is_absolute() or parent.resolve(strict=True)!=parent or root.exists() or root.is_symlink():
        raise ValueError('Choose a new canonical profile directory; existing profiles remain untouched.')
    if os.name=='nt' and (len(root.drive)!=2 or root.drive[1]!=':'):raise ValueError('Local drive required.')
    if root.name in ('','.','..') or ':' in root.name:raise ValueError('Invalid target name.')
    for q in (parent,*parent.parents):plain(q,'dir')
    acl(parent)
    # Complete validation before creation. Duplicate source/targets rejected.
    data=[];seen=set()
    for row in doc['rows']:
        key=row['target'].casefold()
        if key in seen:raise ValueError('Duplicate target.')
        seen.add(key)
        target=safe_relative(row['target']);src=safe_relative(row['source'])
        if not (src.parts[0]=='skills' or row['source']=='scripts/qwenpool-daily/qwenpool-leaf.cjs'):
            raise ValueError('Unqualified asset group.')
        data.append((row,target,verified_bytes(row,source)))
    if not data or len(data)>40:raise ValueError('Invalid asset count.')
    stage=pathlib.Path(tempfile.mkdtemp(prefix='.qwenpool-profile-stage-',dir=parent));acl(stage)
    def directory(p):
        if p==stage:return
        if not p.exists():
            directory(p.parent);p.mkdir(exist_ok=False)
        plain(p,'dir');acl(p)
    def create(p,value):
        directory(p.parent)
        with p.open('xb') as f:f.write(value);f.flush();os.fsync(f.fileno())
        plain(p,'file');acl(p)
    for rel in DIRS:directory(stage/rel)
    for row,target,raw in data:
        if row['source']=='scripts/qwenpool-daily/qwenpool-leaf.cjs':
            create(stage/'workspace'/'scripts'/'qwenpool-daily'/target,raw)
        else:
            create(stage/'skills'/target,raw)
            create(stage/'opencode'/'skills'/target,raw)
    create(stage/'t3home'/'userdata'/'cli-command-first-launch',b'')
    create(stage/'qwenpool-portable-layout.json',MARKER)
    if root.exists() or root.is_symlink():raise ValueError('Existing profile untouched.')
    # Same-volume rename; Windows refuses existing target. No removal or overwrite.
    stage.rename(root)
    return root
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--root',required=True,type=pathlib.Path);p.add_argument('--create-profile',action='store_true')
    a=p.parse_args()
    if os.name!='nt':raise SystemExit('Only Windows profile provisioning qualified.')
    if not a.create_profile:raise SystemExit('Explicit --create-profile required.')
    out=provision(a.root,source=SOURCE,doc=read_manifest(),acl=windows_private_acl,confirm=True)
    print('Fresh portable profile staged; no credentials, providers, app or gateway launched:',out)
if __name__=='__main__':main()
