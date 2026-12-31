import {test} from "node:test";
import assert from "node:assert/strict";
import {compileScope,verifyProbe,scopeHash,rulesHash,ScopeError} from "./workerScope.ts";
import type {Scope,Consent,Rule,Preflight,Plan,Observation} from "./workerScope.ts";
const H="a".repeat(64), F="b".repeat(64), E="c".repeat(64);
const A="c:/scratch/worker/app.mjs", B="c:/scratch/worker/types.mjs";
const S:Scope={version:1,dedicated_worker:true,runtime_mode:"supervised",read_mode:"ask",tenant:"tenant",project:"scratch",owner:"owner",
  task_id:"app-slice",clone_id:"clone",native_session_id:"native-session",generation:H,host:"host",platform:"windows",
  root:"c:/scratch/worker",read:[A,B],edit:[A]};
const R:Rule[]=[{action:"shell",resource:"*",effect:"ask"},{action:"edit",resource:"*",effect:"ask"},{action:"mcp-example_*",resource:"*",effect:"allow"}];
function c(s:Scope=S):Consent{return {scope_sha:scopeHash(s),owner:s.owner,consent_sha:F,issued_at:90,expires_at:150,revoked:false}}
function p(s:Scope=S,r:readonly Rule[]=R):Preflight{return {scope_sha:scopeHash(s),consent_sha:F,original_rules_sha:rulesHash(r),
  native_policy_sha:E,native_evidence:H,observed_at:98,expires_at:120,no_saved_or_session_grants:true,isolated_existing_regular_files:true,
  decisions:[...s.read.map(path=>({action:"read" as const,path,prior_effect:"allow" as const,hard_effect:"allow" as const,file_evidence:H,aliases_same_effect:true as const})),
    ...s.edit.map(path=>({action:"edit" as const,path,prior_effect:"ask" as const,hard_effect:"allow" as const,file_evidence:H,aliases_same_effect:true as const}))]}}
function compile(s=S,r=R,pre=p(s,r),consent=c(s),now=100){return compileScope(s,consent,r,pre,now)}
function o(x:Plan):Observation{return {plan_sha:x.plan_sha,scope_sha:x.scope_sha,consent_sha:x.consent_sha,native_policy_sha:x.native_policy_sha,
  actual_session_rules_sha:rulesHash(x.session_rules),file_set_sha:x.file_set_sha,live_evidence:E,observed_at:100,revoked:false,no_saved_or_session_grants:true,
  results:x.required_probes}}
test("final rules retained then fail-closed wildcard deny and exact ask only",()=>{
  const x=compile();assert.deepEqual(x.session_rules.slice(0,R.length),R);
  assert.deepEqual(x.session_rules.slice(R.length),[{action:"*",resource:"*",effect:"deny"},
    {action:"read",resource:A,effect:"ask"},{action:"read",resource:B,effect:"ask"},{action:"edit",resource:A,effect:"ask"}]);
  assert(x.optional_project_deny_mirror.every(r=>r.effect==="deny"));
  assert.equal(verifyProbe(x,o(x),100).status,"PROBE_MATCHED_NOT_DISPATCH_AUTHORITY");
});
test("daily, full access, wrong consent owner/session/task and expiry fail",()=>{
  for(const s of [{...S,dedicated_worker:false},{...S,runtime_mode:"full-access"}])
    assert.throws(()=>scopeHash(s as Scope),ScopeError);
  for(const changes of [{native_session_id:"other"},{task_id:"other"},{generation:F},{host:"other"},{clone_id:"other"}])
    assert.throws(()=>compileScope({...S,...changes},c(),R,p(),100),ScopeError);
  for(const consent of [{...c(),owner:"other"},{...c(),revoked:true},{...c(),expires_at:100}])
    assert.throws(()=>compileScope(S,consent as Consent,R,p(),100),ScopeError);
});
test("unsafe or noncanonical paths and off-root reject",()=>{
  for(const path of ["c:/scratch/worker/../secret","c:/scratch/worker/a*","C:/scratch/worker/app.mjs",
    "c:/scratch/worker/not~1","c:/scratch/worker/con.txt","c:/scratch/worker/x:stream",
    "c:/scratch/worker/a.","c:/scratch/worker/a ","c:/scratch/worker2/app.mjs","//server/share/file","c:/scratch/worker",
    "c:/scratch/worker/a\n","c:/scratch/worker\\app.mjs"]){
    assert.throws(()=>scopeHash({...S,read:[path],edit:[]}),ScopeError);
  }
  assert.throws(()=>scopeHash({...S,read:[A,A],edit:[]}),ScopeError);
  assert.throws(()=>scopeHash({...S,read:[B,A],edit:[A]}),ScopeError);
  assert.throws(()=>scopeHash({...S,read:[B],edit:[A]}),ScopeError);
});
test("POSIX canonical source and case-sensitive spelling",()=>{
 const s:Scope={...S,platform:"posix",root:"/tmp/clone",read:["/tmp/clone/App.mjs"],edit:[]};
 assert.equal(compile(s).session_rules.at(-1)?.resource,"/tmp/clone/App.mjs");
});
test("preflight original rules, expiry, no-grant, file authority required",()=>{
 const base=p();
 for(const change of [{original_rules_sha:F},{native_policy_sha:"bad"},{observed_at:101},{expires_at:100},
  {no_saved_or_session_grants:false},{isolated_existing_regular_files:false},{scope_sha:F},{consent_sha:E}]){
   assert.throws(()=>compileScope(S,c(),R,{...base,...change} as Preflight,100),ScopeError);
 }
 assert.throws(()=>compileScope(S,c(),[...R,{action:"*",resource:"*",effect:"allow"}],base,100),ScopeError);
});
test("explicit prior or hard deny must never turn into ask",()=>{
 const base=p();
 for(const change of [{prior_effect:"deny"},{hard_effect:"deny"}]){
   const decisions=[{...base.decisions[0],...change},...base.decisions.slice(1)];
   assert.throws(()=>compileScope(S,c(),R,{...base,decisions} as Preflight,100),ScopeError);
 }
 for(const decisions of [base.decisions.slice(1),[...base.decisions,base.decisions[0]],
  [{...base.decisions[0],path:"c:/scratch/worker/server.mjs"},...base.decisions.slice(1)]]){
   assert.throws(()=>compileScope(S,c(),R,{...base,decisions},100),ScopeError)
 }
});
test("live observation exact hash, consent, expiry and no grants",()=>{
 const x=compile(),ob=o(x);
 for(const change of [{plan_sha:F},{scope_sha:E},{consent_sha:H},{native_policy_sha:F},{actual_session_rules_sha:E},
  {revoked:true},{no_saved_or_session_grants:false},{observed_at:101},{observed_at:99}]){
  assert.throws(()=>verifyProbe(x,{...ob,...change} as Observation,100),ScopeError)
 }
 assert.throws(()=>verifyProbe(x,ob,120),ScopeError);
 assert.throws(()=>verifyProbe({...x},ob,100),ScopeError);
});
test("missing denied-probe, wrong effect, unexpected or duplicate entry fail",()=>{
 const x=compile(),ob=o(x);
 const deny=x.required_probes.find(r=>r.expected==="deny")!;
 assert(x.required_probes.some(r=>r.resource.includes("\\")&&r.expected==="ask"));
 for(const results of [ob.results.slice(1),[...ob.results,ob.results[0]],ob.results.map(r=>r===deny?{...r,expected:"ask" as const}:r),
   [...ob.results,{action:"read",resource:"c:/scratch/worker/server.mjs",expected:"deny" as const}]]){
   assert.throws(()=>verifyProbe(x,{...ob,results},100),ScopeError)
 }
});
test("frozen plan unaffected by caller changes; runtime malformed shapes blocked",()=>{
 const rules=R.map(r=>({...r})),x=compile(S,rules,p(S,rules));rules[0].effect="allow";
 assert.equal(x.session_rules[0].effect,"ask");assert(Object.isFrozen(x.session_rules));assert(Object.isFrozen(x.scope.read));
 const getter={...S};Object.defineProperty(getter,"owner",{get(){throw Error("accessor")},enumerable:true});
 assert.throws(()=>scopeHash(getter),ScopeError);
 assert.throws(()=>scopeHash(new Proxy(S,{get(){throw Error("proxy")}})),ScopeError);
 const revoked=Proxy.revocable(S,{});revoked.revoke();assert.throws(()=>scopeHash(revoked.proxy),ScopeError);
 assert.throws(()=>scopeHash({...S,read:Array(2)}),ScopeError);
});

test("opt-in read preserves only originally allowed exact scope; original ask and edits stay supervised",()=>{
 const s:Scope={...S,read_mode:"preserve-allowed"};
 const base=p(s),decisions=base.decisions.map(d=>d.action==="read"&&d.path===B?{...d,prior_effect:"ask" as const}:d);
 const x=compileScope(s,c(s),R,{...base,decisions},100);
 assert.deepEqual(x.session_rules.slice(R.length),[
  {action:"*",resource:"*",effect:"deny"},{action:"read",resource:A,effect:"allow"},
  {action:"read",resource:B,effect:"ask"},{action:"edit",resource:A,effect:"ask"}]);
 const reads=x.required_probes.filter(r=>r.action==="read"&&(r.resource===A||r.resource==="app.mjs"||r.resource==="C:\\SCRATCH\\WORKER\\APP.MJS"));
 assert.equal(reads.length,3);assert(reads.every(r=>r.expected==="allow"));
 assert.equal(verifyProbe(x,o(x),100).status,"PROBE_MATCHED_NOT_DISPATCH_AUTHORITY");
 assert.throws(()=>compileScope(s,c(),R,base,100),ScopeError);
 const mismatch=[{...decisions[0],aliases_same_effect:false},...decisions.slice(1)];
 assert.throws(()=>compileScope(s,c(s),R,{...base,decisions:mismatch} as Preflight,100),ScopeError);
});

test("read/edit file evidence must agree and live set must match; oversized probe metadata rejects",()=>{
 const baseline=p(),mismatched=baseline.decisions.map(d=>d.action==="edit"?{...d,file_evidence:E}:d);
 assert.throws(()=>compileScope(S,c(),R,{...baseline,decisions:mismatched},100),(err:unknown)=>err instanceof ScopeError&&err.code==="file-evidence-mismatch");
 const x=compile(),ob=o(x);
 assert.throws(()=>verifyProbe(x,{...ob,file_set_sha:F},100),(err:unknown)=>err instanceof ScopeError&&err.code==="stale");
 const order=compileScope(S,c(),R,{...baseline,decisions:[...baseline.decisions].reverse()},100);
 assert.equal(x.file_set_sha,order.file_set_sha);
 for(const change of [{action:"x".repeat(129)},{resource:"x".repeat(513)},{action:"read\0"},{resource:"a\n"}]){
   const results=[{...ob.results[0],...change},...ob.results.slice(1)];
   assert.throws(()=>verifyProbe(x,{...ob,results},100),(err:unknown)=>err instanceof ScopeError&&err.code==="probe-shape");
 }
});