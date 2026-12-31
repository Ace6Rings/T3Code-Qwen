import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {preparePhysicalDrain} from "./physicalDrain.ts";
import {LeafBudget} from "../leaf-budget-v1/leafBudget.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64),G="d".repeat(64),J="e".repeat(64);
const hash=x=>createHash("sha256").update(JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])))).digest("hex");
function fixture({anchor=false}={}){
 const binding={request_id:"r1",generation:H,session_id:"s1",scope_sha:H,packet_plan_sha:E,packet_sha:H,runtime_binding_sha:F,response_format:anchor?"anchor-patch-v1":"raw-json",local_only:true,issued_at:100,expires_at:200,...(anchor?{anchor_map_sha:J}:{})};
 const ledger=new LeafBudget({id:"leaf",generation:H,classification:"mechanical",selection:"low",startedMs:0,limits:{
  maxCalls:1,maxOutput:32,maxWallMs:900,perCallOutput:32,repairCalls:0,repairOutput:0,repairWallMs:0,directParentTokens:100}});
 const lease=ledger.issue(10);assert.ok(Object.isFrozen(lease));
 const assignment={binding,lease,exactAuthorizedLocalAssignment:true,assignmentEvidenceSha:E,engineInstanceSha:F,engineGeneration:14,transportEpochSha:G,slot:2,assignedSeq:1000,assignedHostMs:100_000};
 const release={binding,lease,assignmentEvidenceSha:E,engineInstanceSha:F,engineGeneration:14,transportEpochSha:G,slot:2,assignedSeq:1000,exactPhysicalRequest:true,oneUseAuthenticatedEvidence:true,terminalOutcome:"completed-stop",terminalSeq:1001,terminalHostMs:100_030,releaseKind:"bdone-slot-released",releaseSeq:1002,releaseHostMs:100_035,observedHostMs:100_040,releaseEvidenceSha:J,confirmedSlotReleased:true,confirmedOriginalGenerationGone:false};
 const assignmentProof=Object.freeze({}),releaseProof=Object.freeze({});let taken=false;
 const boundary={verifyAssignment:p=>p===assignmentProof?assignment:null,
  takeVerifiedRelease:p=>{if(p!==releaseProof||taken)return null;taken=true;return release}};
 return {binding,ledger,lease,assignment,release,assignmentProof,releaseProof,boundary,
   prepare:()=>preparePhysicalDrain(binding,lease,assignmentProof,20,boundary)};
}
function verify(f,mutate,now=200){
 const p=f.prepare();assert.equal(p.status,"AWAIT_PHYSICAL_DRAIN");mutate?.();
 return p.verifyRelease(f.releaseProof,now);
}
function rejectRelease(f,mutate){const r=verify(f,()=>mutate(f));assert.equal(r.status,"HOLD_LEASE");assert.equal(f.ledger.summary().needsDrain,true)}
test("exact authenticated BDONE post-release receipt; never settles or grants next dispatch",()=>{
 for(const anchor of [false,true]){
  const f=fixture({anchor}),r=verify(f);
  assert.equal(r.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");
  assert.deepEqual(r,{status:"PHYSICAL_DRAIN_EVIDENCE_ONLY",dispatch_sha:hash(f.binding),lease_generation_sha:H,lease_seq:1,
    assignment_evidence_sha:E,release_evidence_sha:J,engine_instance_sha:F,engine_generation:14,transport_epoch_sha:G,
    slot:2,assigned_seq:1000,terminal_seq:1001,release_seq:1002,assigned_host_ms:100000,terminal_host_ms:100030,
    release_host_ms:100035,observed_host_ms:100040,observed_lease_ms:200,terminal_outcome:"completed-stop",
    release_kind:"bdone-slot-released",late_for_lease:false,requires_failed_settlement:false});
  assert(Object.isFrozen(r));assert.equal(f.ledger.summary().state,"ACTIVE");assert.equal(f.ledger.summary().needsDrain,true);
  assert.throws(()=>f.ledger.issue(201)); // guard itself has no authority to release existing ledger.
 }
});
test("actual confirmed cancellation BDONE drains, only failed settlement",()=>{
 const f=fixture(),r=verify(f,()=>{f.release.terminalOutcome="cancelled"});
 assert.equal(r.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");assert.equal(r.requires_failed_settlement,true);
 f.ledger.complete({lease:f.lease,completedMs:190,usage:{kind:"actual",outputTokens:12},result:"failed",artifacts:0},r.observed_lease_ms);
 assert.equal(f.ledger.summary().state,"ESCALATE");assert.equal(f.ledger.summary().needsDrain,false);
});
test("old original generation verified gone, not merely new generation; failed settlement",()=>{
 const f=fixture(),r=verify(f,()=>Object.assign(f.release,{terminalOutcome:"engine-gone",releaseKind:"original-generation-gone",confirmedSlotReleased:false,confirmedOriginalGenerationGone:true}));
 assert.equal(r.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");assert.equal(r.requires_failed_settlement,true);
 assert.equal(r.engine_generation,14);assert.equal(r.release_kind,"original-generation-gone");
});
test("late exact physical release permits old accounting but never revives success",()=>{
 const f=fixture(),p=f.prepare();f.ledger.tick(900);assert.equal(f.ledger.summary().state,"ESCALATE");assert.equal(f.ledger.summary().needsDrain,true);
 const r=p.verifyRelease(f.releaseProof,1000);assert.equal(r.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");assert(r.late_for_lease&&r.requires_failed_settlement);
 f.ledger.complete({lease:f.lease,completedMs:950,usage:{kind:"unknown"},result:"failed",artifacts:0},1000);
 assert.equal(f.ledger.summary().state,"ESCALATE");assert.equal(f.ledger.summary().needsDrain,false);
 assert.equal(f.ledger.summary().unknownUsageCalls,1);
});
test("unknown/HTTP idle/timeout evidence holds and later exact release can still be observed",()=>{
 const f=fixture(),p=f.prepare();
 for(const evidence of [{status:"HTTP finished"},{status:"idle"},{cancelled:true},{timeout:true},{kind:"BDONE"},null])
  assert.equal(p.verifyRelease(evidence,100).status,"HOLD_LEASE");
 assert.equal(f.ledger.summary().needsDrain,true);
 assert.equal(p.verifyRelease(f.releaseProof,200).status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");
 assert.equal(p.verifyRelease(f.releaseProof,201).reason,"already-verified");
});
for(const mutate of [
 f=>f.assignment.exactAuthorizedLocalAssignment=false,f=>f.assignment.binding={...f.binding},
 f=>f.assignment.lease=fixture().lease,f=>f.assignment.assignmentEvidenceSha="bad",
 f=>f.assignment.engineInstanceSha="bad",f=>f.assignment.engineGeneration=-1,
 f=>f.assignment.transportEpochSha="bad",f=>f.assignment.slot=65536,
 f=>f.assignment.assignedSeq=0,f=>f.assignment.assignedHostMs=NaN,
 f=>f.binding.local_only=false,f=>f.binding.response_format="auto",f=>f.binding.expires_at=1.8e12,
 f=>f.binding.scope_sha=H+"\n",f=>f.boundary.verifyAssignment=()=>null,
 f=>f.boundary.verifyAssignment=()=>{throw Error("private")},
]) test("invalid assignment holds "+mutate.toString(),()=>{
 const f=fixture();mutate(f);assert.equal(f.prepare().status,"HOLD_LEASE");assert.equal(f.ledger.summary().needsDrain,true);
});
for(const mutate of [
 f=>f.release.binding={...f.binding},f=>f.release.lease=fixture().lease,
 f=>f.release.assignmentEvidenceSha=J,f=>f.release.engineInstanceSha=J,
 f=>f.release.engineGeneration=15,f=>f.release.transportEpochSha=J,f=>f.release.slot=3,
 f=>f.release.assignedSeq=1001,f=>f.release.exactPhysicalRequest=false,
 f=>f.release.oneUseAuthenticatedEvidence=false,f=>f.release.terminalSeq=1000,
 f=>f.release.releaseSeq=1001,f=>f.release.releaseSeq=NaN,
 f=>f.release.terminalHostMs=99_999,f=>f.release.releaseHostMs=100_029,
 f=>f.release.observedHostMs=100_034,f=>f.release.releaseEvidenceSha=E,
 f=>f.release.releaseEvidenceSha="bad",f=>f.release.releaseKind="idle",
 f=>f.release.releaseKind="http-finished",f=>f.release.releaseKind="http-cancelled",
 f=>f.release.releaseKind="timeout",f=>f.release.releaseKind="bdone-only",
 f=>f.release.confirmedSlotReleased=false,f=>f.release.confirmedOriginalGenerationGone=true,
 f=>f.release.terminalOutcome="engine-gone",f=>f.release.terminalOutcome="length",
 f=>Object.assign(f.release,{releaseKind:"original-generation-gone",terminalOutcome:"engine-gone",confirmedSlotReleased:false,confirmedOriginalGenerationGone:false}),
 f=>Object.assign(f.release,{releaseKind:"original-generation-gone",terminalOutcome:"completed-stop",confirmedSlotReleased:false,confirmedOriginalGenerationGone:true}),
 f=>Object.assign(f.release,{releaseKind:"original-generation-gone",terminalOutcome:"engine-gone",confirmedSlotReleased:true,confirmedOriginalGenerationGone:true}),
 f=>f.binding.packet_sha=J,f=>f.release.prompt="private",
]) test("reject stale/mismatched/unconfirmed release "+mutate.toString(),()=>rejectRelease(fixture(),mutate));
test("transport callbacks captured before assignment; swapping function cannot fake release",()=>{
 const f=fixture(),p=f.prepare();f.boundary.takeVerifiedRelease=()=>f.release;
 assert.equal(p.verifyRelease({},100).status,"HOLD_LEASE");
 assert.equal(p.verifyRelease(f.releaseProof,200).status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");
});
test("invalid or backward trusted parent clock permanently fails closed",()=>{
 for(const now of [NaN,19,-1,20.5]){
  const f=fixture(),p=f.prepare();assert.equal(p.verifyRelease({},now).reason,"clock");
  assert.equal(p.verifyRelease(f.releaseProof,200).reason,"clock");
 }
});
test("host monotonic clock independent from parent lease clock across heterogeneous hosts",()=>{
 const f=fixture();f.assignment.assignedHostMs=2e9;f.release.terminalHostMs=2e9+30;f.release.releaseHostMs=2e9+35;f.release.observedHostMs=2e9+40;
 const r=verify(f,null,21);assert.equal(r.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");
 assert.equal(r.observed_lease_ms,21);assert.equal(r.release_host_ms,2e9+35);
});
test("revoked/malformed proxies and getters fail closed without private data exposure",()=>{
 const f=fixture();f.boundary.verifyAssignment=()=>new Proxy(f.assignment,{get(){throw Error("private")}});
 assert.equal(f.prepare().status,"HOLD_LEASE");
 const g=fixture();g.boundary.takeVerifiedRelease=()=>new Proxy(g.release,{get(){throw Error("private")}});
 const p=g.prepare();assert.equal(p.verifyRelease({},200).status,"HOLD_LEASE");
 const h=fixture();Object.defineProperty(h.release,"releaseEvidenceSha",{get(){throw Error("private")},enumerable:true});
 assert.equal(verify(h).status,"HOLD_LEASE");
});
test("original revoked proxy binding cannot trigger accessors or authorize drain",()=>{
 const f=fixture(),q=Proxy.revocable(f.binding,{});q.revoke();
 assert.equal(preparePhysicalDrain(q.proxy,f.lease,f.assignmentProof,20,f.boundary).status,"HOLD_LEASE");
});
