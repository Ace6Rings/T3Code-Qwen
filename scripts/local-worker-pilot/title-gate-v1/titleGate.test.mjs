import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {prepareTitleGate} from "./titleGate.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64);
const sha=x=>createHash("sha256").update(x).digest("hex");
function fixture(changes={}){
 const context=Object.freeze({appThreadId:"app-worker",parentThreadId:"app-parent",providerThreadId:"provider-thread",
  providerInstanceId:"provider-instance",nativeSessionId:"ses_123",nativeParentId:null,attemptId:"attempt-1",
  title:"Mechanical leaf 04",providerID:"local",modelID:"qwen",variant:"low",...changes});
 const opt={context,explicitOptIn:true,mechanical:true,hiddenAppWorker:true,localAndFree:true,currentAuthorization:true,titleDisclosureApproved:true,
  packetSha:H,generationSha:E,runtimeBindingSha:F,authorizationEvidenceSha:H,titleSha:sha(context.title??"")};
 const read={context,optIn:opt,currentAuthorization:true,currentAttempt:true,existingExclusiveOwner:true,sameAuthenticatedProvider:true,
  writeOutcome:"fulfilled",nativeSessionId:context.nativeSessionId,nativeParentId:context.nativeParentId,nativeTitle:context.title,
  providerID:context.providerID,modelID:context.modelID,variant:context.variant,providerInstanceId:context.providerInstanceId,attemptId:context.attemptId,writeCompletedAtMs:190,observedAtMs:200};
 const optProof=Object.freeze({}),readProof=Object.freeze({});
 const boundary={verifyOptIn:p=>p===optProof?Object.freeze(opt):null,verifyReadback:p=>p===readProof?read:null};
 return {context,opt,read,optProof,readProof,boundary,prepare:()=>prepareTitleGate("mechanical-local-opt-in",context,optProof,100,boundary)};
}
function confirm(f,mutate,now=210){
 const p=f.prepare();assert.equal(p.status,"STRICT_EXISTING_TITLE");mutate?.();
 return p.confirm(f.readProof,now);
}
test("ordinary thread retains existing lifecycle, never reads metadata or invokes verifier",()=>{
 const revoked=Proxy.revocable({},{});revoked.revoke();
 assert.deepEqual(prepareTitleGate("ordinary",revoked.proxy,revoked.proxy,NaN,revoked.proxy),
   {status:"UNCHANGED_EXISTING_LIFECYCLE",reason:"ordinary"});
});
test("native root opted mechanical worker exact pre-prompt title readback only",()=>{
 const f=fixture(),p=f.prepare();assert.equal(p.expectedTitle,f.context.title);
 const r=p.confirm(f.readProof,210);
 assert.deepEqual(r,{status:"TITLE_VERIFIED_NOT_DISPATCH_AUTHORITY",titleSha:sha(f.context.title)});
 assert.ok(Object.isFrozen(r));assert.equal(p.confirm(f.readProof,210).reason,"consumed");
});
test("verified true native child already avoids automatic title; keep existing lifecycle",()=>{
 const f=fixture({nativeParentId:"ses_parent",title:"Child session - 2026-12-31T01:02:03.001Z"});
 assert.deepEqual(f.prepare(),{status:"UNCHANGED_EXISTING_LIFECYCLE",reason:"native-child"});
});
test("cached writeTitle skip does not trust cache; exact readback still required",()=>{
 const f=fixture();assert.equal(confirm(f,()=>f.read.writeOutcome="cached-skip").status,"TITLE_VERIFIED_NOT_DISPATCH_AUTHORITY");
 const g=fixture();assert.equal(confirm(g,()=>{g.read.writeOutcome="cached-skip";g.read.nativeTitle="New session - 2026-12-31T01:02:03.001Z"}).status,"BLOCK_OPTED_WORKER");
});
for(const title of [""," "," Mechanical leaf 04","Mechanical leaf 04 ", "New session","Child session",
 "New session - 2026-12-31T01:02:03.001Z","Child session - 2026-12-31T01:02:03.001Z","Untitled","a".repeat(101),
 "x\ny","\x1b[1m","a\u200b","model\0title"])
 test("reject blank/fallback/unsafe opted native root title "+JSON.stringify(title),()=>assert.equal(fixture({title}).prepare().status,"BLOCK_OPTED_WORKER"));
for(const changes of [
 {appThreadId:""},{parentThreadId:""},{parentThreadId:"app-worker"},{providerThreadId:undefined},{providerInstanceId:""},
 {nativeSessionId:""},{nativeParentId:undefined},{nativeParentId:"ses_123"},{attemptId:""},{providerID:""},
 {modelID:undefined},{variant:""},{variant:null}
]) test("missing/malformed immutable context "+JSON.stringify(changes),()=>assert.equal(fixture(changes).prepare().status,"BLOCK_OPTED_WORKER"));
for(const mutate of [
 f=>f.opt.context={...f.context},f=>f.opt.explicitOptIn=false,f=>f.opt.mechanical=false,f=>f.opt.hiddenAppWorker=false,
 f=>f.opt.localAndFree=false,f=>f.opt.currentAuthorization=false,f=>f.opt.titleDisclosureApproved=false,
 f=>f.opt.packetSha="bad",f=>f.opt.generationSha="bad",f=>f.opt.runtimeBindingSha="bad",
 f=>f.opt.authorizationEvidenceSha="bad",f=>f.opt.titleSha=H,f=>f.opt.extra="private",
 f=>f.boundary.verifyOptIn=()=>null,f=>f.boundary.verifyOptIn=()=>{throw Error("unverified")},
]) test("unverified opt-in "+mutate.toString(),()=>{const f=fixture();mutate(f);assert.equal(f.prepare().status,"BLOCK_OPTED_WORKER")});
for(const mutate of [
 f=>f.read.context={...f.context},f=>f.read.optIn={...f.opt},f=>f.read.currentAuthorization=false,
 f=>f.read.currentAttempt=false,f=>f.read.existingExclusiveOwner=false,f=>f.read.sameAuthenticatedProvider=false,
 f=>f.read.writeOutcome="failed",f=>f.read.writeOutcome="timeout",f=>f.read.writeOutcome="unknown",
 f=>f.read.nativeSessionId="ses_other",f=>f.read.nativeParentId="ses_parent",f=>f.read.nativeTitle=undefined,
 f=>f.read.nativeTitle="New session - 2026-12-31T01:02:03.001Z",f=>f.read.nativeTitle="Different explicit title",
 f=>f.read.nativeTitle=f.context.title+" ",f=>f.read.providerID="remote",f=>f.read.modelID="other",
 f=>f.read.variant=undefined,f=>f.read.variant="high",f=>f.read.providerInstanceId="other",f=>f.read.attemptId="other",f=>f.read.writeCompletedAtMs=99,f=>f.read.writeCompletedAtMs=201,f=>f.read.observedAtMs=99,f=>f.read.observedAtMs=211,
 f=>f.read.observedAtMs=NaN,f=>f.read.prompt="private",
]) test("reject write/readback/identity failure "+mutate.toString(),()=>{
 const f=fixture();assert.equal(confirm(f,()=>mutate(f)).status,"BLOCK_OPTED_WORKER");
});
test("readback stale age, backwards clock, unavailable current proof all block",()=>{
 for(const now of [99,1201,NaN]){const f=fixture();assert.equal(confirm(f,null,now).status,"BLOCK_OPTED_WORKER")}
 const f=fixture(),p=f.prepare();assert.equal(p.confirm({},210).status,"BLOCK_OPTED_WORKER");
 assert.equal(p.confirm(f.readProof,210).reason,"consumed");
});
test("no implicit variant fallback: exact undefined accepted and explicit default rejected",()=>{
 const f=fixture({variant:undefined});assert.equal(confirm(f).status,"TITLE_VERIFIED_NOT_DISPATCH_AUTHORITY");
 const g=fixture({variant:undefined});assert.equal(confirm(g,()=>g.read.variant="default").status,"BLOCK_OPTED_WORKER");
});
test("captured trusted verifier, later substitution cannot fake title readback",()=>{
 const f=fixture(),p=f.prepare();f.boundary.verifyReadback=()=>f.read;
 assert.equal(p.confirm({},210).status,"BLOCK_OPTED_WORKER");assert.equal(p.confirm(f.readProof,210).reason,"consumed");
});
test("malformed/proxy/accessor metadata and missing callback fail closed",()=>{
 const f=fixture();f.boundary.verifyOptIn=()=>new Proxy(f.opt,{get(){throw Error("private")}});
 assert.equal(f.prepare().status,"BLOCK_OPTED_WORKER");
 const g=fixture();Object.defineProperty(g.read,"nativeTitle",{get(){throw Error("private")},enumerable:true});
 assert.equal(confirm(g).status,"BLOCK_OPTED_WORKER");
 const h=fixture();assert.equal(prepareTitleGate("mechanical-local-opt-in",h.context,h.optProof,100,undefined).status,"BLOCK_OPTED_WORKER");
 assert.equal(prepareTitleGate("mechanical-local-opt-in",{...h.context},h.optProof,100,h.boundary).status,"BLOCK_OPTED_WORKER");
});
