import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {assembleAnchorPacket,assemblePacket,scopeHash,fileSetHash} from "../anchor-bridge-v1/taskPacket.ts";
import {LeafBudget} from "../leaf-budget-v1/leafBudget.ts";
import {preparePhysicalDrain} from "../physical-drain-v1/physicalDrain.ts";
import {buildAnchorFormat,prepareGrammarGate} from "./grammarGate.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64),G="d".repeat(64),J="e".repeat(64);
const sha=x=>createHash("sha256").update(x).digest("hex"),b64=x=>Buffer.from(x).toString("base64");
function fixture({compact=false,multiple=false,targetChanges={},bindingChanges={},selection="off"}={}){
 const source="function f(){return 0;}\n",old="return 0;",start=source.indexOf(old);
 const files=[{ref:"f1",path:"src/private.js",base_sha:sha(source),file_evidence:E,disclosure_evidence:H,
  ranges:[{ref:"r1",start_byte:0,end_byte:Buffer.byteLength(source),sha256:sha(source)}],
  anchors:[{ref:"a1",kind:"substring",start_byte:start,end_byte:start+old.length,old_sha:sha(old)}]}];
 if(multiple)files[0].anchors.unshift({ref:"a1",kind:"substring",start_byte:0,end_byte:8,old_sha:sha("function")}),files[0].anchors[1].ref="a2";
 const scope={version:1,tenant:"tenant",project:"project",owner:"owner",task_id:"task",generation:H,clone_id:"clone",session_id:"native",consent_sha:E,issued_at:1,expires_at:200,files};
 const snaps=[{ref:"f1",base_sha:files[0].base_sha,file_evidence:E,bytes_b64:b64(source)}],parent={text:"Fix authorized anchor.",disclosure_evidence:H,symbols:[]};
 const budget={max_packet_bytes:65536,max_packet_tokens:8192,tokenizer_sha:F};
 const live={scope_sha:scopeHash(scope),consent_sha:E,file_set_sha:fileSetHash(scope),live_evidence:F,observed_at:98,revoked:false};
 const plan=(compact?assemblePacket:assembleAnchorPacket)(scope,snaps,parent,budget,live,98);
 const binding=Object.freeze({request_id:"r1",generation:H,session_id:"native",scope_sha:scopeHash(scope),packet_plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,runtime_binding_sha:G,response_format:"anchor-patch-v1",local_only:true,anchor_map_sha:plan.anchor_map_sha,issued_at:98,expires_at:150,...bindingChanges});
 const ledger=new LeafBudget({id:"leaf",generation:H,classification:"mechanical",selection,startedMs:0,limits:{
  maxCalls:1,maxOutput:32,maxWallMs:900,perCallOutput:32,repairCalls:0,repairOutput:0,repairWallMs:0,directParentTokens:100}});
 const lease=ledger.issue(10),target=Object.freeze({providerID:"local",modelID:"qwen",variant:"off",runtimeBindingSha:G,
  modelFingerprintSha:H,tokenizerSha:F,engineBuildSha:E,engineInstanceSha:F,engineGeneration:14,...targetChanges});
 const context=Object.freeze({plan,binding,lease,target});
 const format=compact?null:buildAnchorFormat(plan);
 const ready={context,actualTarget:Object.freeze({...target}),explicitOptIn:true,mechanical:true,exactAuthorizedLocalTarget:true,currentAuthorization:true,currentLease:true,
  noHistoryToolsMcpOrExternalActions:true,onePhysicalAttemptNoRetry:true,hardCapsEnforced:true,nativeFailClosedBeforeModel:true,
  immediateActiveNoThinking:true,rawStreamNoNormalization:true,formatSha:format?.formatSha,schemaSha:format?.schemaSha,grammarGid:format?.grammarGid,compileEvidenceSha:E,observedLeaseMs:19};
 const raw=JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"f1.a1",replacement:"return 2;"}]});
 const {issued_at,expires_at,...common}=binding,receipt={...common,status:"completed",raw_response_sha:sha(raw),transport_evidence:H,completed_at:99};
 // Use actual reviewed physical drain guard with authenticated mock tokens; still no native telemetry.
 const assignment={binding,lease,exactAuthorizedLocalAssignment:true,assignmentEvidenceSha:E,engineInstanceSha:target.engineInstanceSha,engineGeneration:target.engineGeneration,transportEpochSha:G,slot:0,assignedSeq:20,assignedHostMs:10000};
 const release={binding,lease,assignmentEvidenceSha:E,engineInstanceSha:target.engineInstanceSha,engineGeneration:target.engineGeneration,transportEpochSha:G,slot:0,assignedSeq:20,exactPhysicalRequest:true,oneUseAuthenticatedEvidence:true,terminalOutcome:"completed-stop",terminalSeq:21,terminalHostMs:10020,releaseKind:"bdone-slot-released",releaseSeq:22,releaseHostMs:10021,observedHostMs:10022,releaseEvidenceSha:J,confirmedSlotReleased:true,confirmedOriginalGenerationGone:false};
 const a={},d={},drainGuard=preparePhysicalDrain(binding,lease,a,20,{verifyAssignment:p=>p===a?assignment:null,takeVerifiedRelease:p=>p===d?release:null});
 const drain=drainGuard.status==="AWAIT_PHYSICAL_DRAIN"?drainGuard.verifyRelease(d,200):null;
 const completion={context,ready,actualTarget:Object.freeze({...target}),receipt,currentAuthorization:true,currentLease:true,oneUseAuthenticatedCompletion:true,exactAuthorizedLocalTarget:true,
  actualNativeGrammarActive:true,immediateActiveAllOutput:true,noFallback:true,noNormalizationOrRepair:true,noHistoryToolsMcpOrExternalActions:true,
  physicalAttempts:1,noRetry:true,hardCapsEnforced:true,finish:"stop",formatSha:format?.formatSha,schemaSha:format?.schemaSha,grammarGid:format?.grammarGid,
  compileEvidenceSha:E,activationEvidenceSha:F,rawResponseSha:sha(raw),rawResponseBytes:Buffer.byteLength(raw),actualOutputTokens:20,drain};
 const capProof=Object.freeze({}),doneProof=Object.freeze({});
 const boundary={verifyReady:(p,f)=>p===capProof&&f.formatSha===format?.formatSha?Object.freeze(ready):null,
  verifyCompletion:p=>p===doneProof?completion:null};
 return {context,plan,binding,lease,target,format,ready,completion,receipt,drain,raw,ledger,capProof,doneProof,boundary,
  prepare:()=>prepareGrammarGate("require-native",context,capProof,20,boundary)};
}
function finalize(f,mutate){const p=f.prepare();assert.equal(p.status,"NATIVE_GRAMMAR_READY_NOT_DISPATCH_AUTHORITY");mutate?.();return p.finalize(f.doneProof,210)}
test("ordinary and separately approved normalized output untouched, no verifier or metadata read",()=>{
 const q=Proxy.revocable({},{});q.revoke();
 for(const mode of ["ordinary","approved-normalized"])assert.equal(prepareGrammarGate(mode,q.proxy,q.proxy,NaN,q.proxy).status,"UNCHANGED_EXISTING_NON_NATIVE_LANE");
});
test("deterministic small schema derived only from actual issued anchor IDs; no paths/old/prompt",()=>{
 const f=fixture({multiple:true}),a=buildAnchorFormat(f.plan),b=buildAnchorFormat(f.plan);
 assert.deepEqual(a,b);assert.equal(a.anchorMapSha,f.plan.anchor_map_sha);
 assert.deepEqual(a.response_format.json_schema.schema.properties.edits.items.properties.anchor.enum,["f1.a1","f1.a2"]);
 assert.equal(a.response_format.json_schema.schema.properties.edits.minItems,2);
 assert.equal(a.response_format.json_schema.schema.properties.edits.maxItems,2);
 const bytes=JSON.stringify(a.response_format),schema=JSON.stringify(a.response_format.json_schema.schema);
 assert.equal(a.formatSha,sha(bytes));assert.equal(a.schemaSha,sha(schema));assert.equal(a.grammarGid,sha("json_schema:1:"+schema).slice(0,16));
 assert(!bytes.includes("src/private.js")&&!bytes.includes("return 0;")&&!bytes.includes("Fix authorized anchor."));
 assert(Object.isFrozen(a)&&Object.isFrozen(a.response_format.json_schema.schema));
});
test("cloned or ordinary compact packet cannot be converted into anchor grammar",()=>{
 const f=fixture();assert.throws(()=>buildAnchorFormat({...f.plan}));
 const c=fixture({compact:true});assert.throws(()=>buildAnchorFormat(c.plan));assert.equal(c.prepare().status,"BLOCK_NATIVE_GRAMMAR");
});
test("actual reviewed lease and physical drain guard fixture, native evidence only; no settlement or acceptance",()=>{
 const f=fixture(),p=f.prepare();assert.equal(p.status,"NATIVE_GRAMMAR_READY_NOT_DISPATCH_AUTHORITY");
 assert.equal(f.drain.status,"PHYSICAL_DRAIN_EVIDENCE_ONLY");
 const r=p.finalize(f.doneProof,210);assert.deepEqual(r,{status:"NATIVE_GRAMMAR_EVIDENCE_ONLY",formatSha:f.format.formatSha,schemaSha:f.format.schemaSha,
   grammarGid:f.format.grammarGid,compileEvidenceSha:E,activationEvidenceSha:F,rawResponseSha:sha(f.raw)});
 assert.equal(f.ledger.summary().needsDrain,true);assert.equal(f.ledger.summary().state,"ACTIVE");
 assert.equal(p.finalize(f.doneProof,210).reason,"consumed");
});
test("valid JSON and status/capability alone never prove compile or activation",()=>{
 const f=fixture();assert.equal(prepareGrammarGate("require-native",f.context,{structured_output:{constrained_decoding:true}},20,f.boundary).status,"BLOCK_NATIVE_GRAMMAR");
 const g=fixture(),p=g.prepare();assert.equal(p.finalize(JSON.parse(g.raw),210).status,"BLOCK_NATIVE_GRAMMAR");assert.equal(p.finalize(g.doneProof,210).reason,"consumed");
});
for(const mutate of [
 f=>f.ready.actualTarget=Object.freeze({...f.target,variant:"low"}),f=>f.ready.context={...f.context},
 f=>f.ready.explicitOptIn=false,f=>f.ready.mechanical=false,f=>f.ready.exactAuthorizedLocalTarget=false,
 f=>f.ready.currentAuthorization=false,f=>f.ready.currentLease=false,f=>f.ready.noHistoryToolsMcpOrExternalActions=false,
 f=>f.ready.onePhysicalAttemptNoRetry=false,f=>f.ready.hardCapsEnforced=false,f=>f.ready.nativeFailClosedBeforeModel=false,
 f=>f.ready.immediateActiveNoThinking=false,f=>f.ready.rawStreamNoNormalization=false,f=>f.ready.formatSha=H,
 f=>f.ready.schemaSha=H,f=>f.ready.grammarGid="1234567890abcdef",f=>f.ready.compileEvidenceSha=undefined,
 f=>f.boundary.verifyReady=()=>null,f=>f.boundary.verifyReady=()=>{throw Error("private")},
]) test("block unavailable/unverified native compile capability "+mutate.toString(),()=>{
 const f=fixture();mutate(f);assert.equal(f.prepare().status,"BLOCK_NATIVE_GRAMMAR");
});
for(const changes of [
 {variant:""},{modelFingerprintSha:"bad"},{engineBuildSha:"bad"},{engineInstanceSha:"bad"},{engineGeneration:-1},{tokenizerSha:H},{runtimeBindingSha:H}
]) test("wrong target profile "+JSON.stringify(changes),()=>assert.equal(fixture({targetChanges:changes}).prepare().status,"BLOCK_NATIVE_GRAMMAR"));
for(const changes of [{response_format:"raw-json"},{anchor_map_sha:H},{packet_sha:H},{local_only:false},{expires_at:1.8e12}])
 test("wrong explicit binding "+JSON.stringify(changes),()=>assert.equal(fixture({bindingChanges:changes}).prepare().status,"BLOCK_NATIVE_GRAMMAR"));
for(const mutate of [
 f=>f.completion.context={...f.context},f=>f.completion.ready={...f.ready},
 f=>f.completion.actualTarget=Object.freeze({...f.target,engineGeneration:15}),
 f=>f.completion.actualTarget=Object.freeze({...f.target,providerID:"remote"}),
 f=>f.completion.actualTarget=Object.freeze({...f.target,modelID:"other"}),
 f=>f.completion.actualTarget=Object.freeze({...f.target,variant:undefined}),
 f=>f.completion.actualTarget=Object.freeze({...f.target,engineBuildSha:H}),
 f=>f.completion.currentAuthorization=false,f=>f.completion.currentLease=false,f=>f.completion.oneUseAuthenticatedCompletion=false,
 f=>f.completion.exactAuthorizedLocalTarget=false,f=>f.completion.actualNativeGrammarActive=false,
 f=>f.completion.immediateActiveAllOutput=false,f=>f.completion.noFallback=false,f=>f.completion.noNormalizationOrRepair=false,
 f=>f.completion.noHistoryToolsMcpOrExternalActions=false,f=>f.completion.physicalAttempts=2,f=>f.completion.noRetry=false,
 f=>f.completion.hardCapsEnforced=false,f=>f.completion.finish="length",f=>f.completion.finish="unknown",
 f=>f.completion.formatSha=H,f=>f.completion.schemaSha=H,f=>f.completion.grammarGid="bad",f=>f.completion.compileEvidenceSha=H,
 f=>f.completion.activationEvidenceSha=E,f=>f.completion.activationEvidenceSha=undefined,
 f=>f.completion.actualOutputTokens=undefined,f=>f.completion.actualOutputTokens=33,f=>f.completion.actualOutputTokens=0,
 f=>f.completion.rawResponseBytes=65537,f=>f.completion.rawResponseSha=H,
 f=>f.receipt.raw_response_sha=H,f=>f.receipt.anchor_map_sha=H,f=>f.receipt.response_format="raw-json",
 f=>f.receipt.completed_at=150,f=>f.receipt.transport_evidence="unknown",
 f=>f.completion.drain=null,f=>f.completion.drain={...f.drain},f=>f.completion.drain=Object.freeze({...f.drain,dispatch_sha:H}),
 f=>f.completion.drain=Object.freeze({...f.drain,engine_generation:15}),
 f=>f.completion.drain=Object.freeze({...f.drain,release_kind:"original-generation-gone",terminal_outcome:"engine-gone",requires_failed_settlement:true}),
 f=>f.completion.drain=Object.freeze({...f.drain,late_for_lease:true}),
 f=>f.completion.drain=Object.freeze({...f.drain,observed_lease_ms:900}),
 f=>f.completion.drain=Object.freeze({...f.drain,release_seq:f.drain.terminal_seq}),
]) test("reject absent/mismatched actual native completion "+mutate.toString(),()=>{
 const f=fixture(),r=finalize(f,()=>mutate(f));assert.equal(r.status,"BLOCK_NATIVE_GRAMMAR");assert.equal(f.ledger.summary().state,"ACTIVE");
});
test("callbacks captured; no replacement verifier or extra private metadata",()=>{
 const f=fixture(),p=f.prepare();f.boundary.verifyCompletion=()=>f.completion;assert.equal(p.finalize({},210).status,"BLOCK_NATIVE_GRAMMAR");
 const g=fixture();g.completion.prompt="private";assert.equal(finalize(g).status,"BLOCK_NATIVE_GRAMMAR");
 const h=fixture();h.boundary.verifyReady=()=>new Proxy(h.ready,{get(){throw Error("private")}});assert.equal(h.prepare().status,"BLOCK_NATIVE_GRAMMAR");
});

test("current native readiness requires fresh parent lease observation; no host-clock conversion",()=>{
 for(const v of [9,21,NaN]){const f=fixture();f.ready.observedLeaseMs=v;assert.equal(f.prepare().status,"BLOCK_NATIVE_GRAMMAR")}
 const f=fixture();assert.equal(prepareGrammarGate("require-native",f.context,f.capProof,900,f.boundary).status,"BLOCK_NATIVE_GRAMMAR");
 for(const v of [NaN,19,900,199]){const g=fixture(),p=g.prepare();assert.equal(p.finalize(g.doneProof,v).status,"BLOCK_NATIVE_GRAMMAR")}
});

test("manual effort immutable: native immediate no-thinking only actual off lease, ordinary/normalized untouched",()=>{
 for(const selection of ["low","medium","high","xhigh"]){
  const f=fixture({selection});assert.equal(f.lease.effort,selection);
  assert.equal(f.prepare().status,"BLOCK_NATIVE_GRAMMAR");
  assert.equal(prepareGrammarGate("ordinary",f.context,f.capProof,20,f.boundary).status,"UNCHANGED_EXISTING_NON_NATIVE_LANE");
  assert.equal(prepareGrammarGate("approved-normalized",f.context,f.capProof,20,f.boundary).status,"UNCHANGED_EXISTING_NON_NATIVE_LANE");
  assert.equal(f.lease.effort,selection);
 }
 const f=fixture({selection:"off"});assert.equal(f.lease.effort,"off");assert.equal(f.prepare().status,"NATIVE_GRAMMAR_READY_NOT_DISPATCH_AUTHORITY");
});
test("exact existing bridge identifier constraints; cannot Admit noncanonical IDs",()=>{
 for(const bindingChanges of [{request_id:"../bad"},{session_id:"x\ny"},{request_id:"a".repeat(81)}]){
  const f=fixture({bindingChanges});assert.equal(f.prepare().status,"BLOCK_NATIVE_GRAMMAR");
 }
});
