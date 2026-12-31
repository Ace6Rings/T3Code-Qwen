"""Pure trusted-parent feedback routing; no execution, filesystem or caching."""
import hashlib,json,re
MAX_BYTES=1_000_000
MAX_FILES=256
MAX_RESULTS=512
MAX_AGGREGATE_RAW=4_000_000
MAX_FEEDBACK=131072
def req(ok,msg):
    if not ok:raise ValueError(msg)
def exact(x,keys):req(type(x) is dict and set(x)==set(keys),'unexpected fields')
def subset(x,required,optional=()):
    req(type(x) is dict and set(required)<=set(x)<=set(required)|set(optional),'unsupported fields')
def enc(x):
    b=json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False,ensure_ascii=True).encode('ascii')
    req(len(b)<=MAX_BYTES,'bytes cap');return b
def sha(b):return hashlib.sha256(b).hexdigest()
def ds(x):return sha(enc(x))
def checksha(x):req(type(x) is str and re.fullmatch('[0-9a-f]{64}',x) is not None,'digest')
def pairs(xs):
    d={}
    for k,v in xs:
        req(k not in d,'duplicate JSON key');d[k]=v
    return d
def badconst(_):raise ValueError('nonfinite JSON')
def dec(raw):
    req(type(raw) is bytes and 0<len(raw)<=MAX_BYTES,'bytes cap')
    try:return json.loads(raw.decode('utf-8','strict'),object_pairs_hook=pairs,parse_constant=badconst)
    except (UnicodeError,RecursionError) as e:raise ValueError('invalid JSON') from e
def ident(x,maxlen=64):
    req(type(x) is str and 0<len(x)<=maxlen and re.fullmatch('[A-Za-z0-9_.:-]+',x) is not None,'identifier');return x
def path(x):
    req(type(x) is str and 0<len(x)<=256 and all(re.fullmatch('[A-Za-z0-9_.-]+',s) and s not in ('.','..') for s in x.split('/')),'unsupported path');return x
def msg(x):
    req(type(x) is str and 0<len(x)<=2048 and all(ord(c)>=32 or c in '\t\n' for c in x),'message shape');return x
def pos(x):req(type(x) is int and 1<=x<=10**9,'region value');return x
def snapshot(x):
    req(type(x) is dict and 1<=len(x)<=MAX_FILES,'snapshot count')
    for k,v in x.items():path(k);checksha(v)
    req(len({k.casefold() for k in x})==len(x),'casefold path collision')
def validate_plan(p):
    exact(p,('version','base','write','read','graph_complete','dependencies','checks','required_kinds','runner_sha'))
    req(p['version']=='feedback-plan-v1','version');snapshot(p['base']);checksha(p['runner_sha']);base=set(p['base'])
    for key in ('write','read'):
        req(type(p[key]) is list and 0<=len(p[key])<=MAX_FILES,'scope count')
        for k in p[key]:path(k);req(k in base,'unknown scope')
        req(len(set(p[key]))==len(p[key]),'duplicate scope')
    req(bool(p['write']) and set(p['write'])<=set(p['read']),'write must be readable')
    req(type(p['graph_complete']) is bool,'graph completeness')
    d=p['dependencies'];req(type(d) is dict and set(d)==base,'dependency roster')
    for k,v in d.items():
        req(type(v) is list and len(v)<=MAX_FILES,'dependencies')
        for a in v:path(a);req(a in base,'unknown dependency')
        req(len(set(v))==len(v),'duplicate dependency')
    checks=p['checks'];req(type(checks) is list and 1<=len(checks)<=128,'check count')
    seen=set()
    for c in checks:
        exact(c,('id','kind','inputs','test_ids','tool_sha','config_sha'))
        k=ident(c['id']);req(k not in seen,'duplicate check');seen.add(k)
        req(c['kind'] in ('test','check','lint','build'),'check kind')
        for k in ('tool_sha','config_sha'):checksha(c[k])
        req(type(c['inputs']) is list and 1<=len(c['inputs'])<=MAX_FILES,'input set')
        for a in c['inputs']:path(a);req(a in base,'unknown input')
        req(len(set(c['inputs']))==len(c['inputs']),'duplicate input')
        ids=c['test_ids'];req(type(ids) is list and len(ids)<=MAX_RESULTS,'test ids')
        for i in ids:ident(i)
        req(len(set(ids))==len(ids) and bool(ids)==(c['kind']=='test'),'test roster')
    kinds=p['required_kinds'];req(type(kinds) is list and all(type(k) is str and k in ('test','check','lint','build') for k in kinds),'required gate kinds')
    req(len(set(kinds))==len(kinds) and {'test','check'}<=set(kinds)<={c['kind'] for c in checks},'required final gate missing')
    enc(p)
    return p
def route(p,candidate):
    validate_plan(p);snapshot(candidate)
    req(set(candidate)==set(p['base']),'added/deleted files blocked')
    changed={k for k in candidate if candidate[k]!=p['base'][k]}
    req(bool(changed) and changed<=set(p['write']),'empty or out-of-scope changes')
    affected=set(changed)
    if p['graph_complete']:
        while True:
            more={k for k,v in p['dependencies'].items() if set(v)&affected}-affected
            if not more:break
            affected.update(more)
        inner=[c['id'] for c in p['checks'] if set(c['inputs'])&affected]
        # No applicable declared check is not a pass; force full plan.
        if not inner:inner=[c['id'] for c in p['checks']]
    else:
        affected=set(candidate);inner=[c['id'] for c in p['checks']]
    return {'plan_sha':ds(p),'candidate_sha':ds(candidate),'changed':sorted(changed),'affected':sorted(affected),'inner':sorted(inner),'final':sorted(c['id'] for c in p['checks'])}
def location(x):
    subset(x,('physicalLocation',),('message','id'))
    pl=x['physicalLocation'];exact(pl,('artifactLocation','region'))
    exact(pl['artifactLocation'],('uri',));u=path(pl['artifactLocation']['uri'])
    r=pl['region'];subset(r,('startLine',),('startColumn','endLine','endColumn'))
    sl=pos(r['startLine']);sc=pos(r['startColumn']) if 'startColumn' in r else None
    el=pos(r['endLine']) if 'endLine' in r else None;ec=pos(r['endColumn']) if 'endColumn' in r else None
    req(ec is None or el is not None,'end column without line')
    req(el is None or el>=sl,'end line order')
    req(el!=sl or sc is None or ec is None or ec>=sc,'end column order')
    note=None;li=None
    if 'message' in x:exact(x['message'],('text',));note=msg(x['message']['text'])
    if 'id' in x:
        li=x['id'];req(type(li) is int and 0<=li<=10**9,'location id')
    return [u,sl,sc,el,ec,note,li]
def sarif(raw):
    """Closed SARIF 2.1.0 subset: refuse unknown result/trace/fix/suppression data."""
    x=dec(raw);subset(x,('version','runs'),('$schema',));req(x['version']=='2.1.0','SARIF version')
    if '$schema' in x:req(type(x['$schema']) is str and len(x['$schema'])<=256,'schema')
    req(type(x['runs']) is list and len(x['runs'])==1,'single run only')
    run=x['runs'][0];exact(run,('tool','invocations','results'))
    exact(run['tool'],('driver',));driver=run['tool']['driver'];exact(driver,('name','version'))
    name=msg(driver['name']);version=msg(driver['version'])
    req(type(run['invocations']) is list and len(run['invocations'])==1,'single invocation')
    inv=run['invocations'][0];exact(inv,('executionSuccessful','exitCode'));req(type(inv['executionSuccessful']) is bool and type(inv['exitCode']) is int and 0<=inv['exitCode']<=255,'invocation outcome')
    results=run['results'];req(type(results) is list and len(results)<=MAX_RESULTS,'result count')
    rows=[]
    for r in results:
        subset(r,('ruleId','level','message','locations'),('relatedLocations',))
        code=ident(r['ruleId'],128);level=r['level'];req(level in ('error','warning','note'),'severity explicit')
        exact(r['message'],('text',));m=msg(r['message']['text'])
        loc=r['locations'];related=r.get('relatedLocations',[])
        req(type(loc) is list and 1<=len(loc)<=16 and type(related) is list and len(related)<=16,'locations count')
        rows.append([code,level,m,[location(a) for a in loc],[location(a) for a in related]])
    return {'source_sha':sha(raw),'driver':[name,version],'invocation':[inv['executionSuccessful'],inv['exitCode']],'rows':rows}
def compact(raw,allowed_read):
    a=sarif(raw)
    req(type(allowed_read) is list and len(allowed_read)<=MAX_FILES,'read scope')
    for p in allowed_read:path(p)
    req(len(set(allowed_read))==len(allowed_read),'duplicate read scope')
    approved=set(allowed_read);groups={};outside=[]
    for i,row in enumerate(a['rows']):
        if any(loc[0] not in approved for loc in row[3]+row[4]):
            outside.append(i);continue
        k=enc(row)
        if k not in groups:groups[k]=[row,[]]
        groups[k][1].append(i)
    # Exact duplicates preserved by ordinal multiplicity; no semantic merging.
    packet={'format':'diagnostic-compact-v1','source_sha':a['source_sha'],'driver':a['driver'],'invocation':a['invocation'],'total':len(a['rows']),'outside_count':len(outside),'groups':list(groups.values())}
    enc(packet)
    # Parent alone keeps raw source and outside ordinals; worker sees packet only.
    return {'packet':packet,'outside_ordinals':outside,'normalized':a}
def expand(packet):
    exact(packet,('format','source_sha','driver','invocation','total','outside_count','groups'));req(packet['format']=='diagnostic-compact-v1','format')
    total=packet['total'];req(type(total) is int and 0<=total<=MAX_RESULTS,'total')
    req(type(packet['outside_count']) is int and 0<=packet['outside_count']<=total,'outside count')
    out={}
    for row,indices in packet['groups']:
        for i in indices:
            req(type(i) is int and 0<=i<total and i not in out,'ordinal');out[i]=row
    req(len(out)+packet['outside_count']==total,'lost ordinal')
    return [out[i] for i in sorted(out)]
def decide(p,candidate,receipts,phase,run_sha,approved_feedback_sha=None):
    rt=route(p,candidate);req(phase in ('inner','final'),'phase');checksha(run_sha)
    expected=set(rt[phase]); byid={c['id']:c for c in p['checks']}
    req(type(receipts) is list and len(receipts)<=128,'receipt count')
    total_raw=0
    for pair in receipts:
        exact(pair,('receipt','sarif_raw'));req(type(pair['sarif_raw']) is bytes,'raw type');total_raw+=len(pair['sarif_raw']);req(total_raw<=MAX_AGGREGATE_RAW,'aggregate raw cap')
    if approved_feedback_sha is not None:checksha(approved_feedback_sha)
    seen=set();failures=[];parent_only=[];packets=[]
    for pair in receipts:
        exact(pair,('receipt','sarif_raw'))
        r=pair['receipt'];raw=pair['sarif_raw']
        exact(r,('check_id','plan_sha','candidate_sha','runner_sha','tool_sha','config_sha','phase','run_sha','complete','truncated','exit_code','signal','diagnostic_sha','tests'))
        k=r['check_id'];req(type(k) is str and k in expected and k not in seen,'unknown/duplicate receipt');seen.add(k);c=byid[k]
        req(r['phase']==phase and r['run_sha']==run_sha,'stale phase/run receipt')
        req(r['plan_sha']==rt['plan_sha'] and r['candidate_sha']==rt['candidate_sha'] and r['runner_sha']==p['runner_sha'] and r['tool_sha']==c['tool_sha'] and r['config_sha']==c['config_sha'],'stale receipt')
        req(type(r['complete']) is bool and type(r['truncated']) is bool and type(r['exit_code']) is int and 0<=r['exit_code']<=255,'completion metadata')
        req(r['signal'] is None or type(r['signal']) is str and 1<=len(r['signal'])<=32,'signal')
        req(type(raw) is bytes and sha(raw)==r['diagnostic_sha'],'diagnostic custody')
        d=compact(raw,p['read']);a=d['normalized']
        req(a['invocation'][1]==r['exit_code'],'exit mismatch')
        tests=r['tests'];req(type(tests) is list and len(tests)<=MAX_RESULTS,'test reports');t={}
        for x in tests:
            exact(x,('id','status'));i=ident(x['id']);req(i not in t and x['status'] in ('pass','fail','skip','unknown'),'test status/duplicate');t[i]=x['status']
        nfail=len(failures)
        if set(t)!=set(c['test_ids']):failures.append([k,'missing or extra tests']);parent_only.append(k)
        if any(v!='pass' for v in t.values()):failures.append([k,'nonpassing test'])
        if any(v in ('skip','unknown') for v in t.values()):parent_only.append(k)
        if not r['complete'] or r['truncated'] or r['signal'] is not None:failures.append([k,'incomplete runner']);parent_only.append(k)
        if r['exit_code']!=0 or not a['invocation'][0]:failures.append([k,'runner failed'])
        if any(row[1]=='error' for row in a['rows']):failures.append([k,'compiler error'])
        if d['outside_ordinals']:parent_only.append(k)
        if (r['exit_code']!=0 or not a['invocation'][0]) and not a['rows'] and all(v=='pass' for v in t.values()):parent_only.append(k)
        # Never provide private expected test/gold results to leaf.
        if len(failures)>nfail:packets.append({'check_id':k,'packet':d['packet'],'failed_test_ids':sorted(i for i,v in t.items() if v=='fail')})
    missing=sorted(expected-seen)
    if missing:failures.append(['plan','missing checks']);parent_only.extend(missing)
    status='blocked-parent-review' if parent_only else ('repair-needed' if failures else ('inner-pass-not-final' if phase=='inner' else 'final-evidence-pass-not-promotion'))
    private=[] if parent_only or status!='repair-needed' else packets
    feedback={'plan_sha':rt['plan_sha'],'candidate_sha':rt['candidate_sha'],'phase':phase,'run_sha':run_sha,'packets':private}
    fb=enc(feedback);req(len(fb)<=MAX_FEEDBACK,'aggregate feedback cap')
    approval_sha=sha(fb) if private else None
    if approved_feedback_sha is not None:req(approval_sha==approved_feedback_sha,'feedback approval mismatch')
    # The caller must be trusted and obtain content-scope approval for this exact digest.
    return {'status':status,'phase':phase,'route':rt,'failures':failures,'parent_only_checks':sorted(set(parent_only)),'private_feedback':feedback if private else None,'feedback_approval_sha':approval_sha,'worker_packets':private if approved_feedback_sha is not None else []}
def evaluate(p,candidate,receipts,phase,run_sha,approved_feedback_sha=None):
    """Parent entrypoint: fail closed on unsupported schema, never emit partial feedback."""
    try:return decide(p,candidate,receipts,phase,run_sha,approved_feedback_sha)
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError,RecursionError,OverflowError):
        return {'status':'blocked-parent-review','phase':'unknown','worker_packets':[],'failures':[['plan','invalid scope, unsupported diagnostic or unbound receipt']]}
