// Offline integration fixture with the existing independently reviewed pure modules.
// Keep their exact source hashes; no user repo or model inference.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {prepareTextOnly} from "./admission.ts";
import {LeafBudget} from "../leaf-budget-v1/leafBudget.ts";
import {assemblePacket,scopeHash,fileSetHash} from "../packet-bridge-v1/taskPacket.ts";
import {compilePacketBridge} from "../packet-bridge-v1/packetBridge.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64);
const sha=s=>createHash("sha256").update(s).digest("hex"), b64=s=>Buffer.from(s).toString("base64");
const old="function f(){return 0;}", replacement="function f(){return 2;}", source=old+"\n";
const clock={bridgeTime:98,monotonicMs:10},later={bridgeTime:100,monotonicMs:200};
function fixture() {
 const file={ref:"f1",path:"src/example.js",base_sha:sha(source),file_evidence:E,disclosure_evidence:H,
  ranges:[{ref:"r1",start_byte:0,end_byte:Buffer.byteLength(source),sha256:sha(source)}],
  anchors:[{ref:"a1",kind:"line",start_byte:0,end_byte:Buffer.byteLength(old),old_sha:sha(old)}]};
 const scope={version:1,tenant:"tenant",project:"project",owner:"owner",task_id:"task",generation:H,clone_id:"clone",session_id:"native",consent_sha:E,issued_at:1,expires_at:200,files:[file]};
 const snaps=[{ref:"f1",base_sha:file.base_sha,file_evidence:E,bytes_b64:b64(source)}];
 const obs=at=>({scope_sha:scopeHash(scope),consent_sha:scope.consent_sha,file_set_sha:fileSetHash(scope),live_evidence:F,observed_at:at,revoked:false});
 const parent={text:"Fix authorized f1 behavior.",disclosure_evidence:H,symbols:[]};
 const budget={max_packet_bytes:65536,max_packet_tokens:8192,tokenizer_sha:F};
 const plan=assemblePacket(scope,snaps,parent,budget,obs(98),98);
 const token={packet_sha:plan.packet_sha,tokenizer_sha:F,actual_tokens:100,count_evidence:H};
 const binding={request_id:"req-1",generation:scope.generation,session_id:scope.session_id,scope_sha:scopeHash(scope),packet_plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,runtime_binding_sha:F,response_format:"raw-json",local_only:true,issued_at:98,expires_at:150};
 const ledger=new LeafBudget({id:"task",generation:H,classification:"mechanical",selection:"low",startedMs:0,limits:{
   maxCalls:1,maxOutput:32,maxWallMs:900,perCallOutput:32,repairCalls:0,repairOutput:0,repairWallMs:0,directParentTokens:100
 }});
 const lease=ledger.issue(10); assert.ok(lease); assert.ok(Object.isFrozen(lease));
 const target={providerID:"local",modelID:"qwen",variant:"low",profile_sha:E,endpoint_sha:F,runtime_binding_sha:F};
 const a={binding,lease,target,limits:{maxPacketBytes:65536,maxInputTokens:8192,maxOutputBytes:1024},packetBytes:plan.packet_bytes,renderedInputTokens:100};
 const r={adapter:"dedicated-local-one-shot",localAndFree:true,exactResolvedTarget:true,exactLeaseCurrent:true,onePhysicalAttempt:true,noRetry:true,noHistoryOrTools:true,noExternalActions:true,hardInputOutputDeadlineCaps:true,actualUsageAndFinish:true,physicalDrain:true,renderedInputTokens:a.renderedInputTokens,packetBytes:a.packetBytes,packetSha:binding.packet_sha,maxCompletionTokens:lease.maxCompletionTokens,maxOutputBytes:1024,deadlineMs:lease.deadlineMs,bridgeGeneration:binding.generation,leafGeneration:lease.generation};
 const raw=JSON.stringify({protocol:"compact-patch-v2",edits:[{path:"f1",kind:"line",old,replacement}]});
 const c={binding,lease,target,exactRequest:true,physicalAttempts:1,drained:true,noExternalActions:true,retry:false,cancelled:false,finish:"stop",usage:{kind:"actual",outputTokens:20},completedMs:190,completedAt:99,outputBytes:Buffer.byteLength(raw),rawResponseSha:sha(raw),transportEvidence:E};
 const proof=Object.freeze({});
 const boundary={verifyCurrent:()=>ledger.summary().state==="ACTIVE"?r:null,verifyCompletion:e=>e===proof?c:null};
 return {ledger,lease,a,r,c,proof,boundary,compile:receipt=>compilePacketBridge(plan,scope,snaps,parent,obs(100),token,binding,receipt,b64(raw),100)};
}
test("real reviewed LeafBudget issue and real packetBridge receipt route produce private plan only",()=>{
 const f=fixture(),p=prepareTextOnly(f.a,clock,f.boundary);assert.equal(p.ok,true);
 const result=p.finalize(f.proof,later);assert.equal(result.ok,true);
 const plan=f.compile(result.receipt);
 assert.equal(plan.status,"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY");
 assert.equal(Buffer.from(plan.compact_plan.files[0].bytes_b64,"base64").toString(),replacement+"\n");
 f.ledger.complete({lease:f.lease,completedMs:result.completedMs,usage:result.usage,result:"complete",artifacts:1,artifactSha:plan.plan_sha},later.monotonicMs);
 assert.equal(f.ledger.summary().state,"AWAIT_VERIFY");assert.equal(f.ledger.summary().actualOutputTokens,20);
});
test("real foreign lease has same fields but no exact identity",()=>{
 const f=fixture(),g=fixture();assert.deepEqual(f.lease,g.lease);assert.notEqual(f.lease,g.lease);
 const p=prepareTextOnly(f.a,clock,f.boundary);f.c.lease=g.lease;
 const res=p.finalize(f.proof,later);assert.equal(res.ok,false);assert.equal(res.disposition,"hold-until-trusted-drain");
 assert.equal(f.ledger.summary().needsDrain,true);
});
test("real known drained unknown usage settles existing budget as escalation, not receipt",()=>{
 const f=fixture(),p=prepareTextOnly(f.a,clock,f.boundary);f.c.usage={kind:"unknown"};
 const res=p.finalize(f.proof,later);assert.equal(res.ok,false);assert.equal(res.disposition,"settle-existing-lease");
 f.ledger.complete({lease:f.lease,completedMs:f.c.completedMs,usage:f.c.usage,result:"failed",artifacts:0},later.monotonicMs);
 assert.equal(f.ledger.summary().state,"ESCALATE");assert.equal(f.ledger.summary().unknownUsageCalls,1);
});
