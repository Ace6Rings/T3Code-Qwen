"""Pure JSON/base64 stdio entrypoint for a trusted parent, NOT a worker tool."""
import base64,sys
from semantic import encode,decode,exact,require,export_scope,validate_merge,MAX_BYTES

def unpack(x):
    require(type(x) is str and len(x)<=4*((MAX_BYTES+2)//3),'b64 length')
    try:b=base64.b64decode(x,validate=True)
    except Exception as e:raise ValueError('base64 encoding') from e
    require(base64.b64encode(b).decode('ascii')==x and len(b)<=MAX_BYTES,'noncanonical or oversized b64')
    return b

def pack(x):return base64.b64encode(x).decode('ascii')

def handle(raw):
    try:
        d=decode(raw)
        if type(d) is dict and d.get('op')=='export':
            exact(d,('op','base_b64','request_id','target_ids','allowed_ops','halo_nm'))
            p=export_scope(unpack(d['base_b64']),d['request_id'],d['target_ids'],d['allowed_ops'],d['halo_nm'])
            return dict(p,packet_b64=pack(p.pop('packet')),status='issued-private-parent-packet')
        exact(d,('op','base_b64','offers'));require(d['op']=='merge','operation')
        require(type(d['offers']) is list and len(d['offers'])<=32,'offer count')
        offers=[]
        for o in d['offers']:
            exact(o,('scope','packet_b64','response_b64'))
            offers.append({'scope':o['scope'],'packet':unpack(o['packet_b64']),'response':unpack(o['response_b64'])})
        p=validate_merge(unpack(d['base_b64']),offers)
        if p['candidate'] is not None:p['candidate_b64']=pack(p.pop('candidate'))
        return p
    except (ValueError,KeyError,TypeError,UnicodeError,RecursionError):
        return {'status':'blocked','reason':'invalid trusted-parent input','candidate':None,'writes':[]}
def main():
    raw=sys.stdin.buffer.read(MAX_BYTES+1)
    d=handle(raw)
    try:result=encode(d)
    except ValueError:result=b'{"status":"blocked","reason":"receipt exceeds limit","candidate":null,"writes":[]}'
    sys.stdout.buffer.write(result+b'\n')
    return 1 if b'"status":"blocked"' in result else 0
if __name__=='__main__':raise SystemExit(main())
