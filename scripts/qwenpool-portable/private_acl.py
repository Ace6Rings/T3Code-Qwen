# SPDX-License-Identifier: AGPL-3.0-only
# Author/Maintainer: Ace6Rings (AI-assisted development)
class StateSecurityError(OSError): pass

def windows_private_acl(path):
    """Read-only native NTFS DACL inspection. Reject ambiguous or broad grants.
    Normal current-user, SYSTEM, Administrators basic ACEs accepted; other
    allow ACEs and unknown/conditional ACE types are rejected. No ACL changes.
    """
    import ctypes as c
    from ctypes import wintypes as w
    a=c.WinDLL("advapi32",use_last_error=True);k=c.WinDLL("kernel32",use_last_error=True)
    P=c.c_void_p;PP=c.POINTER(P);D=w.DWORD;PD=c.POINTER(D);B=w.BOOL
    def bind(lib,name,ret,args):
        fn=getattr(lib,name);fn.restype=ret;fn.argtypes=args;return fn
    getprocess=bind(k,"GetCurrentProcess",w.HANDLE,[])
    open_token=bind(a,"OpenProcessToken",B,[w.HANDLE,D,c.POINTER(w.HANDLE)])
    get_token=bind(a,"GetTokenInformation",B,[w.HANDLE,D,P,D,PD])
    close=bind(k,"CloseHandle",B,[w.HANDLE])
    localfree=bind(k,"LocalFree",P,[P])
    named=bind(a,"GetNamedSecurityInfoW",D,[w.LPWSTR,D,D,PP,PP,PP,PP,PP])
    convert=bind(a,"ConvertStringSidToSidW",B,[w.LPCWSTR,PP])
    equal=bind(a,"EqualSid",B,[P,P]);valid_sid=bind(a,"IsValidSid",B,[P])
    get_acl=bind(a,"GetAclInformation",B,[P,P,D,D])
    ace_at=bind(a,"GetAce",B,[P,D,PP])
    get_volume=bind(k,"GetVolumePathNameW",B,[w.LPCWSTR,w.LPWSTR,D])
    drive_type=bind(k,"GetDriveTypeW",w.UINT,[w.LPCWSTR])
    volume_info=bind(k,"GetVolumeInformationW",B,[w.LPCWSTR,w.LPWSTR,D,PD,PD,PD,w.LPWSTR,D])
    class AclSize(c.Structure):
        _fields_=[("count",D),("bytes_used",D),("bytes_free",D)]
    class AceHeader(c.Structure):
        _fields_=[("type",c.c_ubyte),("flags",c.c_ubyte),("size",c.c_ushort)]
    token=w.HANDLE();sd=P();owner=P();dacl=P();system=P();admins=P();owner_rights=P()
    try:
        vol=c.create_unicode_buffer(32768);fs=c.create_unicode_buffer(32);flags=D()
        if not get_volume(str(path),vol,len(vol)) or drive_type(vol.value)!=3 or not volume_info(vol.value,None,0,None,None,c.byref(flags),fs,len(fs)) or fs.value.upper()!="NTFS" or not flags.value&0x8:
            raise StateSecurityError("State requires a local NTFS volume with persistent ACLs")
        if not open_token(getprocess(),8,c.byref(token)):raise StateSecurityError("Unable to verify current Windows account")
        needed=D();get_token(token,1,None,0,c.byref(needed))
        if not 1<=needed.value<=65536:raise StateSecurityError("Invalid Windows account token")
        buf=c.create_string_buffer(needed.value)
        if not get_token(token,1,buf,needed,c.byref(needed)):raise StateSecurityError("Unable to verify Windows account SID")
        current=c.cast(buf,PP)[0]
        if not current or not valid_sid(current):raise StateSecurityError("Invalid Windows account SID")
        if named(str(path),1,0x1|0x4,c.byref(owner),None,c.byref(dacl),None,c.byref(sd))!=0 or not owner or not dacl or not valid_sid(owner) or not equal(owner,current):
            raise StateSecurityError("State owner or DACL is not verified as the current Windows account")
        # CPython 3.12+ uses OWNER RIGHTS for private directories. Only
        # accept it after verifying that this account owns the exact object.
        if not convert("S-1-3-4",c.byref(owner_rights)):
            raise StateSecurityError("Unable to verify Windows owner rights SID")
        if not convert("S-1-5-18",c.byref(system)) or not convert("S-1-5-32-544",c.byref(admins)):
            raise StateSecurityError("Unable to verify Windows system/admin SIDs")
        info=AclSize()
        if not get_acl(dacl,c.byref(info),c.sizeof(info),2) or not 1<=info.count<=4096:
            raise StateSecurityError("Invalid or empty Windows state DACL")
        for i in range(info.count):
            ace=P()
            if not ace_at(dacl,i,c.byref(ace)) or not ace:raise StateSecurityError("Unable to inspect Windows state ACL")
            h=AceHeader.from_address(ace.value)
            # Basic access-allowed/denied ACEs only. Inspect every ACE,
            # including inherit-only grants, because descendants hold secrets.
            if h.type not in (0,1) or h.size<20:raise StateSecurityError("Unsupported Windows state ACL entry")
            sid=P(ace.value+8)
            if not valid_sid(sid):raise StateSecurityError("Invalid Windows state ACL SID")
            if h.type==0 and not any(equal(sid,who) for who in (current,system,admins,owner_rights)):
                raise StateSecurityError("State ACL grants access to another account/group; choose a private account folder")
    finally:
        for p in (sd,system,admins,owner_rights):
            if p:localfree(p)
        if token:close(token)
