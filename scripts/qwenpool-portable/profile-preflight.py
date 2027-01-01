# SPDX-License-Identifier: AGPL-3.0-only; Ace6Rings, AI-assisted private launch preflight.
"""Read metadata/DACLs only, apart from the exact marker; no provider or model calls."""
import pathlib, stat, sys
from private_acl import windows_private_acl
from provision import DIRS, MARKER, plain
MAX_ITEMS=100000

def verify(root,acl=windows_private_acl):
 root=pathlib.Path(root)
 if not root.is_absolute() or root.resolve(strict=True)!=root or root==root.parent or len(root.drive)!=2 or root.drive[1]!=':':raise ValueError('Invalid canonical profile.')
 for p in (root,*root.parents):plain(p,'dir')
 acl(root)
 for name in DIRS:plain(root/name,'dir')
 marker=root/'qwenpool-portable-layout.json';m=plain(marker,'file')
 if m.st_nlink!=1 or m.st_size!=len(MARKER) or marker.read_bytes()!=MARKER:raise ValueError('Invalid marker.')
 stack=[root];count=0
 while stack:
  d=stack.pop();plain(d,'dir')
  for p in d.iterdir():
   count+=1
   if count>MAX_ITEMS:raise ValueError('Profile exceeds bounded preflight.')
   s=p.lstat()
   if p.is_symlink() or getattr(s,'st_file_attributes',0)&0x400 or p.resolve(strict=True)!=p:raise ValueError('Redirected profile member.')
   if stat.S_ISDIR(s.st_mode):stack.append(p)
   elif not stat.S_ISREG(s.st_mode) or s.st_nlink!=1:raise ValueError('Nonordinary or shared profile file.')
   acl(p)
 return count
if __name__=='__main__':
 try:
  if len(sys.argv)!=2:raise ValueError('Exact profile root required.')
  print('Private ACL preflight passed:',verify(sys.argv[1]),'descendants')
 except Exception:
  print('Private ACL preflight refused.',file=sys.stderr);sys.exit(78)