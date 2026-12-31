import { test } from "node:test";
import assert from "node:assert/strict";
import {prepareTextOnly} from "./admission.ts";
const h="a".repeat(64), j="b".repeat(64), now={bridgeTime:1100,monotonicMs:100}, done={bridgeTime:1200,monotonicMs:200};
function fixture() {
  const a={binding:{request_id:"r1",generation:h,session_id:"s1",scope_sha:h,packet_plan_sha:h,packet_sha:h,runtime_binding_sha:h,response_format:"raw-json",local_only:true,issued_at:1000,expires_at:2000},
    lease:{leafId:"l1",generation:j,seq:1,phase:"initial",effort:"low",maxCompletionTokens:32,deadlineMs:900,issuedMs:10},
    target:{providerID:"local",modelID:"qwen",variant:"low",profile_sha:h,endpoint_sha:h,runtime_binding_sha:h},
    limits:{maxPacketBytes:100,maxInputTokens:100,maxOutputBytes:100},packetBytes:70,renderedInputTokens:50};
  const r={adapter:"dedicated-local-one-shot",localAndFree:true,exactResolvedTarget:true,exactLeaseCurrent:true,onePhysicalAttempt:true,noRetry:true,noHistoryOrTools:true,noExternalActions:true,hardInputOutputDeadlineCaps:true,actualUsageAndFinish:true,physicalDrain:true,renderedInputTokens:50,packetBytes:70,packetSha:h,maxCompletionTokens:32,maxOutputBytes:100,deadlineMs:900,bridgeGeneration:h,leafGeneration:j};
  const c={binding:{...a.binding},lease:a.lease,target:{...a.target},exactRequest:true,physicalAttempts:1,drained:true,noExternalActions:true,retry:false,cancelled:false,finish:"stop",usage:{kind:"actual",outputTokens:20},completedMs:190,completedAt:1190,outputBytes:40,rawResponseSha:j,transportEvidence:h};
  // Sole trust boundary: mock only recognizes unforgeable in-process exact token.
  const token=Object.freeze({});
  const boundary={verifyCurrent:()=>r,verifyCompletion:e=>e===token?c:null};
  return {a,r,c,token,boundary,prepare:()=>prepareTextOnly(a,now,boundary)};
}
function complete(f, mutate, later=done) {
 const p=f.prepare(); assert.equal(p.ok,true); mutate?.(); return p.finalize(f.token,later);
}
test("exact bridge receipt fields, trusted actual usage, no output or extra data",()=>{
 const f=fixture();
 f.a.binding.secret="never spread into receipt";
 const result=complete(f); assert.equal(result.ok,true);
 const {secret,issued_at,expires_at,...binding}=f.a.binding;
 assert.deepEqual(result.receipt,{...binding,status:"completed",raw_response_sha:j,transport_evidence:f.c.transportEvidence,completed_at:1190});
 assert.deepEqual(result.usage,{kind:"actual",outputTokens:20});
 assert.equal(result.disposition,"compile-bridge-then-settle-existing-lease");
});
test("native experimental.generate.text always refuses before finalization",()=>{
 const f=fixture(); f.r.adapter="experimental.generate.text"; const p=f.prepare();
 assert.deepEqual(p,{ok:false,reason:"unsupported-adapter",disposition:"not-dispatched"});
});
for(const key of ["localAndFree","exactResolvedTarget","exactLeaseCurrent","onePhysicalAttempt","noRetry","noHistoryOrTools","noExternalActions","hardInputOutputDeadlineCaps","actualUsageAndFinish","physicalDrain"])
 test("preflight refuses missing "+key,()=>{const f=fixture();f.r[key]=false;assert.equal(f.prepare().ok,false)});
for(const mutate of [
 f=>f.a.packetBytes=101,f=>f.a.renderedInputTokens=101,f=>f.a.binding.packet_sha="bad",
 f=>f.a.lease.generation=2,f=>f.a.lease.maxCompletionTokens=0,f=>f.a.binding.local_only=false,
 f=>f.a.target.runtime_binding_sha=j,f=>f.a.binding.expires_at=1100,f=>f.a.lease.deadlineMs=100,
 f=>f.r.renderedInputTokens=49,f=>f.r.maxCompletionTokens=33,f=>f.r.deadlineMs=901,f=>f.r.bridgeGeneration=j,f=>f.r.leafGeneration=h,
 f=>f.a.renderedInputTokens=NaN,
]) test("deny invalid or mismatched admission "+mutate.toString(),()=>{
 const f=fixture();mutate(f);assert.equal(f.prepare().ok,false);
});
test("unknown forged receipt cannot settle or produce bridge receipt",()=>{
 const f=fixture(),p=f.prepare(); assert.equal(p.ok,true);
 assert.deepEqual(p.finalize({...f.c},done),{ok:false,reason:"unverified",disposition:"hold-until-trusted-drain"});
 assert.equal(p.finalize(f.token,done).reason,"closed");
});
for(const mutate of [
 f=>f.c.binding.request_id="other",f=>f.c.binding.generation=j,f=>f.c.binding.scope_sha=j,
 f=>f.c.binding.packet_plan_sha=j,f=>f.c.binding.packet_sha=j,f=>f.c.binding.runtime_binding_sha=j,
 f=>f.c.binding.response_format="fenced-json",f=>f.c.target.providerID="other",f=>f.c.target.modelID="other",
 f=>f.c.target.variant=undefined,f=>f.c.target.endpoint_sha=j,f=>f.c.target.profile_sha=j,
 f=>f.c.exactRequest=false,f=>f.c.drained=false,f=>f.c.lease={...f.c.lease},
]) test("mismatched identity or unknown drain "+mutate.toString(),()=>{
 const f=fixture();const res=complete(f,()=>mutate(f));assert.equal(res.ok,false);assert.equal(res.disposition,"hold-until-trusted-drain");
});
for(const mutate of [
 f=>f.a.binding={...f.a.binding},f=>f.a.lease={...f.a.lease},f=>f.a.target={...f.a.target},
 f=>f.a.binding.expires_at=3000,f=>f.a.lease.maxCompletionTokens=33,
 f=>f.a.target.variant="high",f=>f.a.packetBytes=71,f=>f.a.limits.maxOutputBytes=101,
 f=>f.r.exactLeaseCurrent=false,
]) test("stale live authority or mutation "+mutate.toString(),()=>{
 const f=fixture(),res=complete(f,()=>mutate(f));assert.equal(res.reason,"stale");assert.equal(res.disposition,"settle-existing-lease");
});
for(const mutate of [
 f=>f.c.physicalAttempts=2,f=>f.c.retry=true,f=>f.c.cancelled=true,f=>f.c.noExternalActions=false,
 f=>f.c.finish="length",f=>f.c.finish="tool",f=>f.c.finish="unknown",f=>f.c.usage={kind:"unknown"},
 f=>f.c.usage.outputTokens=33,f=>f.c.usage.outputTokens=0,f=>f.c.usage.outputTokens=NaN,
 f=>f.c.outputBytes=101,f=>f.c.outputBytes=0,f=>f.c.rawResponseSha="bad",
 f=>f.c.transportEvidence=null,f=>f.c.transportEvidence={private:"no"},f=>f.c.completedMs=201,f=>f.c.completedAt=1201,f=>f.c.completedMs=99,
]) test("refuse drained incomplete/overbudget result "+mutate.toString(),()=>{
 const f=fixture(),res=complete(f,()=>mutate(f));assert.equal(res.reason,"incomplete"); assert.equal(res.disposition,"settle-existing-lease");
});
test("stale deadline, logical bridge time or backwards clocks fail closed",()=>{
 for(const later of [{bridgeTime:2000,monotonicMs:200},{bridgeTime:1200,monotonicMs:900},{bridgeTime:1099,monotonicMs:200},{bridgeTime:1200,monotonicMs:99}]){
  const f=fixture();assert.equal(complete(f,null,later).ok,false);
 }
});
test("success one-use, stale replay cannot issue receipt",()=>{
 const f=fixture(),p=f.prepare();assert.equal(p.ok,true);assert.equal(p.finalize(f.token,done).ok,true);
 assert.deepEqual(p.finalize(f.token,done),{ok:false,reason:"closed",disposition:"hold-until-trusted-drain"});
});
test("invalid verifier exceptions contained, no leaked malicious values",()=>{
 const f=fixture();f.boundary.verifyCurrent=()=>{throw Error("private")};
 assert.deepEqual(f.prepare(),{ok:false,reason:"preflight",disposition:"not-dispatched"});
 const g=fixture(),p=g.prepare();g.boundary.verifyCompletion=()=>{throw Error("private")};
 assert.deepEqual(p.finalize(g.token,done),{ok:false,reason:"unverified",disposition:"hold-until-trusted-drain"});
});

test("bridge logical time positive safe integer <= 1e12; not wall-clock epoch milliseconds",()=>{
  for(const t of [0,1.8e12,NaN,1000.5]){
    const f=fixture(); assert.equal(prepareTextOnly(f.a,{bridgeTime:t,monotonicMs:100},f.boundary).ok,false);
  }
  const f=fixture(); f.a.binding.expires_at=1.8e12; assert.equal(f.prepare().ok,false);
  const g=fixture(); g.a.binding.issued_at=1; assert.equal(g.prepare().ok,true);
});
