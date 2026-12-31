"""Trusted parent-only preparer for exact Blood Linux release. No network or execution."""
import hashlib,os,pathlib,shutil,sys,tarfile,stat
WANT='6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b'
SIZE=149681457
def need(ok):
    if not ok:raise SystemExit('Archive or empty private root is not exact; stop.')
need(len(sys.argv)==3)
archive=pathlib.Path(sys.argv[1]);root=pathlib.Path(sys.argv[2]);need(root.is_dir() and not root.is_symlink() and not any(root.iterdir()))
st=root.stat();need(st.st_uid==os.geteuid() and stat.S_IMODE(st.st_mode)==0o700)
need(archive.is_file() and not archive.is_symlink())
# Same open descriptor used to hash and extract; exclusive parent custody required.
fd=os.open(archive,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
with os.fdopen(fd,'rb') as f:
    s=os.fstat(f.fileno());need(stat.S_ISREG(s.st_mode) and s.st_size==SIZE)
    need(hashlib.file_digest(f,'sha256').hexdigest()==WANT);f.seek(0)
    with tarfile.open(fileobj=f,mode='r:gz') as t:
        ms=t.getmembers();seen=set();total=0
        for m in ms:
            n=pathlib.PurePosixPath(m.name)
            need(not n.is_absolute() and '..' not in n.parts and '\\' not in m.name and n.parts and str(n) not in seen and (m.isfile() or m.isdir()) and not (m.mode&0o7000))
            seen.add(str(n));total+=m.size
        need(len(ms)==113 and total==284716676)
        out=root/'compiler';out.mkdir(mode=0o700)
        for m in ms:
            dest=out/pathlib.PurePosixPath(m.name)
            if m.isdir():dest.mkdir(parents=True,exist_ok=True);continue
            dest.parent.mkdir(parents=True,exist_ok=True)
            with t.extractfile(m) as src,dest.open('xb') as target:shutil.copyfileobj(src,target)
            os.chmod(dest,0o700 if m.mode&0o111 else 0o600);os.utime(dest,(m.mtime,m.mtime))
print('Verified archive/extraction: 113 entries; 284716676 bytes')
