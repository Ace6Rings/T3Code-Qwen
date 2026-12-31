"""Original synthetic inputs only. No invocation of any compiler/test runner."""
import json
from feedback import ds,sha,enc,route
def h(n):return sha(str(n).encode())
def plan():
    base={k:h(i) for i,k in enumerate(['src/core.c','src/app.c','src/unrelated.c','tests/core.test','tests/other.test','build.conf'],1)}
    def check(i,kind,inputs,ids=()):return {'id':i,'kind':kind,'inputs':inputs,'test_ids':list(ids),'tool_sha':h(i+'-tool'),'config_sha':h(i+'-config')}
    return {'version':'feedback-plan-v1','base':base,'write':['src/core.c'],'read':['src/core.c','src/app.c'],'graph_complete':True,'dependencies':{'src/core.c':[],'src/app.c':['src/core.c'],'src/unrelated.c':[],'tests/core.test':['src/core.c'],'tests/other.test':['src/unrelated.c'],'build.conf':[]},'checks':[check('test-core','test',['tests/core.test'],['core-basic','core-boundary']),check('test-other','test',['tests/other.test'],['other-basic']),check('compile','check',['src/core.c','src/app.c','src/unrelated.c']),check('lint','lint',['src/core.c','src/app.c','src/unrelated.c']),check('build','build',['src/app.c','src/unrelated.c','build.conf'])],'required_kinds':['test','check','lint','build'],'runner_sha':h('independent-runner')}
def candidate(p=None):
    p=p or plan();return dict(p['base'],**{'src/core.c':h('changed')})
def loc(path,line,col=None,note=None,i=None):
    q={'physicalLocation':{'artifactLocation':{'uri':path},'region':{'startLine':line}}}
    if col is not None:q['physicalLocation']['region']['startColumn']=col
    if note is not None:q['message']={'text':note}
    if i is not None:q['id']=i
    return q
def row(path='src/core.c',line=10,code='E101',level='error',message='Expected integer; found string.'):
    return {'ruleId':code,'level':level,'message':{'text':message},'locations':[loc(path,line,5)],'relatedLocations':[loc('src/app.c',24,9,'Call site; expected integer.',1)]}
def log(rows=(),exit_code=0,execution=True,pretty=True):
    x={'version':'2.1.0','$schema':'https://json.schemastore.org/sarif-2.1.0.json','runs':[{'tool':{'driver':{'name':'synthetic-compiler','version':'1.0'}},'invocations':[{'executionSuccessful':execution,'exitCode':exit_code}],'results':list(rows)}]}
    return json.dumps(x,indent=2 if pretty else None,separators=None if pretty else (',',':')).encode()
def receipt(p,c,k,raw=None,exit_code=0,complete=True,truncated=False,signal=None,tests=None,phase="final",run_sha=None):
    if raw is None:raw=log(exit_code=exit_code,execution=exit_code==0)
    check=next(x for x in p['checks'] if x['id']==k);r=route(p,c)
    return {'receipt':{'check_id':k,'phase':phase,'run_sha':run_sha or h(phase+'-run'),'plan_sha':r['plan_sha'],'candidate_sha':r['candidate_sha'],'runner_sha':p['runner_sha'],'tool_sha':check['tool_sha'],'config_sha':check['config_sha'],'complete':complete,'truncated':truncated,'exit_code':exit_code,'signal':signal,'diagnostic_sha':sha(raw),'tests':tests if tests is not None else [{'id':i,'status':'pass'} for i in check['test_ids']]},'sarif_raw':raw}
def all_receipts(p,c,phase):return [receipt(p,c,k,phase=phase) for k in route(p,c)[phase]]
