/** Pure opt-in parent packet -> private compact-patch-v2 plan. No I/O or dispatch/apply authority. */
import {createHash} from "node:crypto";
import {types} from "node:util";
import {assemblePacket,assembleAnchorPacket,isIssuedAnchorPacket,anchorMapForIssuedPlan,verifyPacketBudget,scopeHash,fileSetHash} from "./taskPacket.ts";
import type {Scope,Snapshot,ParentContract,Observation,TokenObservation,PacketPlan,AnchorPacketPlan} from "./taskPacket.ts";
import {compilePatch,decodeCompactResponse} from "./compactPatch.ts";
import type {Contract,PatchPlan} from "./compactPatch.ts";
import {compileAnchorPatch} from "../anchor-id-v1/anchorPatch.ts";
import type {AnchorPlan} from "../anchor-id-v1/anchorPatch.ts";
import type {Lease} from "../leaf-budget-v1/leafBudget.ts";
type Digest=string;
type Format=Contract["response_format"];

/** Trusted parent record, created before dispatch; not model output. */
export interface DispatchBinding {
  readonly request_id:string;readonly generation:Digest;readonly session_id:string;
  readonly scope_sha:Digest;readonly packet_plan_sha:Digest;readonly packet_sha:Digest;
  readonly runtime_binding_sha:Digest;readonly response_format:Format;
  readonly local_only:true;readonly issued_at:number;readonly expires_at:number;
}
/** Trusted runtime completion receipt; authentication/one-use ledger belongs to parent. */
export interface ResponseReceipt {
  readonly request_id:string;readonly generation:Digest;readonly session_id:string;
  readonly scope_sha:Digest;readonly packet_plan_sha:Digest;readonly packet_sha:Digest;
  readonly runtime_binding_sha:Digest;readonly response_format:Format;
  readonly local_only:true;readonly status:"completed";readonly raw_response_sha:Digest;
  readonly transport_evidence:Digest;readonly completed_at:number;
}
/** Explicit versioned mode; existing compact validators do not accept these records. */
export interface AnchorDispatchBinding extends Omit<DispatchBinding,"response_format"> {
  readonly response_format:"anchor-patch-v1";readonly anchor_map_sha:Digest;
}
export interface AnchorResponseReceipt extends Omit<ResponseReceipt,"response_format"> {
  readonly response_format:"anchor-patch-v1";readonly anchor_map_sha:Digest;
}
/** Existing external trusted authority must attest actual one-use claim and physical drain.
 * This type is NOT authentication by itself. There is no default live implementation.
 */
export interface VerifiedAnchorCompletion {
  readonly binding:AnchorDispatchBinding;readonly receipt:AnchorResponseReceipt;readonly lease:Lease;
  readonly oneUseAuthenticatedClaim:true;readonly currentLease:true;readonly drained:true;readonly physicalAttempts:1;
  readonly noRetry:true;readonly noHistoryToolsOrExternalActions:true;readonly exactLocalTarget:true;
  readonly hardCapsEnforced:true;readonly cancelled:false;readonly finish:"stop";
  readonly actualOutputTokens:number;readonly completedMs:number;readonly observedMs:number;
}
export interface AnchorBridgePlan {
  readonly status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY";
  readonly protocol:"packet-anchor-bridge-v1";
  readonly task_id:string;readonly generation:Digest;readonly session_id:string;readonly request_id:string;
  readonly packet_plan_sha:Digest;readonly packet_sha:Digest;readonly scope_sha:Digest;readonly consent_sha:Digest;
  readonly file_set_sha:Digest;readonly runtime_binding_sha:Digest;readonly dispatch_sha:Digest;
  readonly receipt_sha:Digest;readonly live_observation_sha:Digest;readonly raw_response_sha:Digest;
  readonly expanded_response_sha:Digest;readonly anchor_map_sha:Digest;readonly token_observation_sha:Digest;
  readonly scoped_base_manifest_sha:Digest;readonly scoped_candidate_manifest_sha:Digest;
  readonly reference_file_count:number;readonly anchor_plan:AnchorPlan;
  readonly usage:Readonly<{kind:"actual";outputTokens:number}>;readonly completedMs:number;readonly observedMs:number;
  readonly plan_sha:Digest;
}
export interface BridgePlan {
  readonly status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY";
  readonly protocol:"packet-compact-bridge-v1";
  readonly task_id:string;readonly generation:Digest;readonly session_id:string;readonly request_id:string;
  readonly packet_plan_sha:Digest;readonly packet_sha:Digest;readonly scope_sha:Digest;
  readonly consent_sha:Digest;readonly file_set_sha:Digest;readonly runtime_binding_sha:Digest;
  readonly dispatch_sha:Digest;readonly receipt_sha:Digest;readonly live_observation_sha:Digest;
  readonly raw_response_sha:Digest;readonly translated_response_sha:Digest;
  readonly token_observation_sha:Digest;readonly alias_mapping_sha:Digest;
  readonly scoped_base_manifest_sha:Digest;readonly scoped_candidate_manifest_sha:Digest;
  readonly reference_file_count:number;
  readonly compact_plan:PatchPlan;readonly translated_response_b64:string;readonly plan_sha:Digest;
}
export class BridgeError extends Error{readonly code:string;constructor(code:string){super(code);this.name="BridgeError";this.code=code}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new BridgeError(code)}
function obj(x:unknown,keys:readonly string[]):asserts x is Record<string,unknown>{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x));
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const d=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable));
}
function id(x:unknown):asserts x is string{
  req(typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x),"identity");
}
function digest(x:unknown):asserts x is Digest{req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity")}
function time(x:unknown):asserts x is number{req(typeof x==="number"&&Number.isSafeInteger(x)&&x>=1&&x<=1e12,"time")}
function canonical(x:unknown):string{
  if(x===null||["string","number","boolean"].includes(typeof x))return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
function sha(x:string|Uint8Array):Digest{return createHash("sha256").update(x).digest("hex")}
function hash(x:unknown):Digest{return sha(canonical(x))}
function freeze<T>(x:T):T{if(x!==null&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x)}return x}
const COMMON=Object.freeze(["request_id","generation","session_id","scope_sha","packet_plan_sha","packet_sha",
  "runtime_binding_sha","response_format","local_only"] as const);
function common(x:Record<string,unknown>,anchorMode=false):void{
  id(x.request_id);id(x.session_id);
  for(const k of ["generation","scope_sha","packet_plan_sha","packet_sha","runtime_binding_sha"])digest(x[k]);
  req(anchorMode?x.response_format==="anchor-patch-v1":x.response_format==="raw-json"||x.response_format==="fenced-json","format");
  req(x.local_only===true,"local-only");
}
function dispatch(x:unknown):asserts x is DispatchBinding{
  obj(x,[...COMMON,"issued_at","expires_at"]);common(x);time(x.issued_at);time(x.expires_at);
  req(x.issued_at<x.expires_at,"time");
}
function receipt(x:unknown):asserts x is ResponseReceipt{
  obj(x,[...COMMON,"status","raw_response_sha","transport_evidence","completed_at"]);common(x);
  req(x.status==="completed","completion");digest(x.raw_response_sha);digest(x.transport_evidence);time(x.completed_at);
}
function anchorDispatch(x:unknown):asserts x is AnchorDispatchBinding{
  obj(x,[...COMMON,"anchor_map_sha","issued_at","expires_at"]);common(x,true);digest(x.anchor_map_sha);
  time(x.issued_at);time(x.expires_at);req(x.issued_at<x.expires_at,"time");
}
function anchorReceipt(x:unknown):asserts x is AnchorResponseReceipt{
  obj(x,[...COMMON,"anchor_map_sha","status","raw_response_sha","transport_evidence","completed_at"]);common(x,true);
  digest(x.anchor_map_sha);req(x.status==="completed","completion");digest(x.raw_response_sha);digest(x.transport_evidence);time(x.completed_at);
}
/** Caller must authenticate dispatch/receipt and claim request once under a durable ledger outside this module.
 * Input plan must be issued by the imported, reviewed packet assembler in this process.
 * This function does not execute, approve, integrate, or write anything.
 */
function verifyBridgeCustody(plan:PacketPlan,scope:Scope,snapshots:readonly Snapshot[],parent:ParentContract,
  live:Observation,token:TokenObservation,expected:DispatchBinding|AnchorDispatchBinding,
  completed:ResponseReceipt|AnchorResponseReceipt,now:number,anchorMode:boolean):void{
  time(now);
  // Validates original issued immutable plan identity, fresh scope/consent/evidence and exact tokenizer observation.
  verifyPacketBudget(plan,scope,live,now,token);
  req(plan.alias_translation_required===true,"namespace");
  if(anchorMode){
    req(isIssuedAnchorPacket(plan),"anchor-packet");anchorDispatch(expected);anchorReceipt(completed);
    req(expected.anchor_map_sha===plan.anchor_map_sha&&completed.anchor_map_sha===plan.anchor_map_sha,"anchor-map-binding");
  }else{
    req(!isIssuedAnchorPacket(plan),"compact-packet");dispatch(expected);receipt(completed);
  }
  for(const k of COMMON)req(expected[k]===completed[k],"receipt-binding");
  req(expected.generation===scope.generation&&expected.session_id===scope.session_id&&expected.scope_sha===scopeHash(scope)
    &&expected.packet_plan_sha===plan.plan_sha&&expected.packet_sha===plan.packet_sha,"dispatch-binding");
  req(scope.issued_at<=expected.issued_at&&expected.issued_at<=completed.completed_at&&completed.completed_at<=now
    &&now<expected.expires_at&&expected.expires_at<=scope.expires_at,"stale");
  // Reassemble from ALL currently supplied snapshots, including reference-only files.
  // Observation may change; compare invariant packet and private handoff rather than fresh plan digest.
  const current=anchorMode?assembleAnchorPacket(scope,snapshots,parent,plan.budget,live,now):assemblePacket(scope,snapshots,parent,plan.budget,live,now);
  req(current.packet_sha===plan.packet_sha&&current.scope_sha===plan.scope_sha&&current.file_set_sha===plan.file_set_sha
    &&canonical(current.private_handoff)===canonical(plan.private_handoff),"packet-drift");
  if(anchorMode)req(isIssuedAnchorPacket(plan)&&isIssuedAnchorPacket(current)&&current.anchor_map_sha===plan.anchor_map_sha,"anchor-map-binding");

}
function scopedManifests(all:PacketPlan["private_handoff"],compact:PatchPlan){
  const baseManifest:Record<string,string>=Object.create(null),candidateManifest:Record<string,string>=Object.create(null);
  const byPath=new Map(all.filter(f=>f.anchors.length>0).map(f=>[f.path,f]));
  const changed=new Map(compact.files.map(f=>[f.path,f]));
  for(const f of all){
    const change=changed.get(f.path);
    req(!change||byPath.has(f.path)&&change.base_sha===f.base_sha,"compiled-scope");
    baseManifest[f.path]=f.base_sha;candidateManifest[f.path]=change?.candidate_sha??f.base_sha;
    changed.delete(f.path);
  }
  req(changed.size===0,"compiled-scope");
  return {baseManifest,candidateManifest};
}
export function compilePacketBridge(plan:PacketPlan,scope:Scope,snapshots:readonly Snapshot[],parent:ParentContract,
  live:Observation,token:TokenObservation,expected:DispatchBinding,completed:ResponseReceipt,response_b64:string,now:number):BridgePlan{
  verifyBridgeCustody(plan,scope,snapshots,parent,live,token,expected,completed,now,false);

  const all=plan.private_handoff,editable=all.filter(f=>f.anchors.length>0);
  const byAlias=new Map(editable.map(f=>[f.ref,f]));
  req(editable.length>0,"edit-authority");
  // Exact reviewed parser rejects duplicate decoded keys, unknown fields, malformed fences and size violations.
  // Decode only the raw receipt-bound visible response; model-provided digest is not used.
  const raw=decodeCompactResponse(response_b64,completed.raw_response_sha,expected.response_format);
  const edits=raw.map(e=>{
    const file=byAlias.get(e.path);req(file,"alias-edit-authority");
    // Only change path. Keep exact old/replacement text and kind, including Unicode and CRLF.
    return {path:file.path,kind:e.kind,old:e.old,replacement:e.replacement};
  });
  const translated=Buffer.from(canonical({protocol:"compact-patch-v2",edits}),"utf8");
  req(translated.length<=65536,"translated-size");
  const translatedSha=sha(translated),snapByRef=new Map(snapshots.map(x=>[x.ref,x]));
  const contract:Contract={protocol:"compact-patch-v2",task_id:scope.task_id,generation:scope.generation,
    response_sha:translatedSha,response_format:"raw-json",
    allowed:editable.map(f=>({path:f.path,base_sha:f.base_sha,indent_recovery:false,
      newline_for_no_eol:null,allowed_old_sha:f.allowed_old_sha}))};
  const compact=compilePatch(contract,editable.map(f=>({path:f.path,sha256:f.base_sha,bytes_b64:snapByRef.get(f.ref)!.bytes_b64})),translated.toString("base64"));

  // Hash-only authority in the downstream compact compiler is narrowed here to the precise
  // parent-approved anchor kind, location and actual OLD bytes. No fuzzy or alias/kind substitution.
  const byPath=new Map(editable.map(f=>[f.path,f]));
  for(const e of compact.edits){
    const f=byPath.get(e.path);req(f&&e.match==="strict","compiled-scope");
    req(f.anchors.some(a=>a.kind===e.kind&&a.start_byte===e.start_byte&&a.end_byte===e.end_byte
      &&a.old_sha===e.actual_old_sha),"compiled-anchor-scope");
  }
  const {baseManifest,candidateManifest}=scopedManifests(all,compact);
  // Scope manifest includes all provided packet files; never imply this is the whole clone.
  const partial={status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY" as const,protocol:"packet-compact-bridge-v1" as const,
    task_id:scope.task_id,generation:scope.generation,session_id:scope.session_id,request_id:expected.request_id,
    packet_plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,scope_sha:scopeHash(scope),consent_sha:scope.consent_sha,
    file_set_sha:fileSetHash(scope),runtime_binding_sha:expected.runtime_binding_sha,dispatch_sha:hash(expected),
    receipt_sha:hash(completed),live_observation_sha:hash(live),raw_response_sha:completed.raw_response_sha,translated_response_sha:translatedSha,
    token_observation_sha:hash(token),alias_mapping_sha:hash(all.map(f=>({ref:f.ref,path:f.path,base_sha:f.base_sha,
      file_evidence:f.file_evidence,anchors:f.anchors,edit_authority:f.anchors.length>0}))),
    scoped_base_manifest_sha:hash(baseManifest),scoped_candidate_manifest_sha:hash(candidateManifest),
    reference_file_count:all.length-editable.length,compact_plan:compact,translated_response_b64:translated.toString("base64")};
  return freeze({...partial,plan_sha:hash(partial)});
}

/**
 * New optional source-only route. Existing authenticated one-use authority must
 * implement takeVerifiedCompletion; no default, no raw receipt rewriting, no apply.
 * If actual transport/claim/drain is unavailable this route rejects.
 */
export function compileAnchorPacketBridge(plan:AnchorPacketPlan,scope:Scope,snapshots:readonly Snapshot[],parent:ParentContract,
  live:Observation,token:TokenObservation,expected:AnchorDispatchBinding,completed:AnchorResponseReceipt,
  response_b64:string,now:number,lease:Lease,proof:unknown,
  takeVerifiedCompletion:(proof:unknown)=>VerifiedAnchorCompletion|null):AnchorBridgePlan{
  verifyBridgeCustody(plan,scope,snapshots,parent,live,token,expected,completed,now,true);
  req(typeof takeVerifiedCompletion==="function","completion-authority");
  // The external authority, not this pure helper, authenticates/consumes the
  // actual completed claim, proves physical drain and binds the existing lease.
  const expectedSha=hash(expected),receiptSha=hash(completed),liveSha=hash(live),tokenSha=hash(token);
  let claim:VerifiedAnchorCompletion|null;
  try{claim=takeVerifiedCompletion(proof)}catch{throw new BridgeError("completion-authority")}
  // Recheck shared authority after the trusted callback; it may not mutate custody.
  verifyBridgeCustody(plan,scope,snapshots,parent,live,token,expected,completed,now,true);
  req(hash(expected)===expectedSha&&hash(completed)===receiptSha&&hash(live)===liveSha&&hash(token)===tokenSha,"receipt-binding");
  obj(claim,["binding","receipt","lease","oneUseAuthenticatedClaim","currentLease","drained","physicalAttempts","noRetry",
    "noHistoryToolsOrExternalActions","exactLocalTarget","hardCapsEnforced","cancelled","finish","actualOutputTokens","completedMs","observedMs"]);
  obj(lease,["leafId","generation","seq","phase","effort","maxCompletionTokens","deadlineMs","issuedMs"]);
  req(claim.binding===expected&&claim.receipt===completed&&claim.lease===lease&&
    claim.oneUseAuthenticatedClaim===true&&claim.currentLease===true&&claim.drained===true&&claim.physicalAttempts===1&&
    claim.noRetry===true&&claim.noHistoryToolsOrExternalActions===true&&claim.exactLocalTarget===true&&
    claim.hardCapsEnforced===true&&claim.cancelled===false&&claim.finish==="stop"&&Object.isFrozen(lease),"completion-authority");
  id(lease.leafId);digest(lease.generation);
  req(Number.isSafeInteger(lease.seq)&&lease.seq>=1&&lease.seq<=64&&
    (lease.phase==="initial"||lease.phase==="repair")&&["off","low","medium","high","xhigh"].includes(lease.effort)&&
    Number.isSafeInteger(lease.maxCompletionTokens)&&lease.maxCompletionTokens>=1&&lease.maxCompletionTokens<=1_000_000&&
    Number.isSafeInteger(lease.issuedMs)&&lease.issuedMs>=0&&Number.isSafeInteger(lease.deadlineMs)&&
    lease.deadlineMs>lease.issuedMs,"lease-schema");
  req(Number.isSafeInteger(claim.actualOutputTokens)&&claim.actualOutputTokens>0&&
    claim.actualOutputTokens<=lease.maxCompletionTokens&&Number.isSafeInteger(claim.completedMs)&&
    Number.isSafeInteger(claim.observedMs)&&claim.completedMs>=lease.issuedMs&&
    claim.completedMs<=claim.observedMs&&claim.observedMs<lease.deadlineMs,"lease-budget");
  // All references were already checked by the shared original custody gate.
  // Only actual predeclared substring anchors from issued scope may be edited.
  const all=plan.private_handoff,editable=all.filter(f=>f.anchors.length>0);
  const byRef=new Map(snapshots.map(s=>[s.ref,s]));
  const allowed=anchorMapForIssuedPlan(plan);
  req(allowed.length===editable.length&&editable.length>0,"edit-authority");
  const anchorPlan=compileAnchorPatch({protocol:"anchor-patch-v1",task_id:scope.task_id,generation:scope.generation,
    anchor_map_sha:plan.anchor_map_sha,response_sha:completed.raw_response_sha,allowed},
    editable.map(f=>({path:f.path,sha256:f.base_sha,bytes_b64:byRef.get(f.ref)!.bytes_b64})),response_b64);
  req(anchorPlan.raw_response_sha===completed.raw_response_sha&&anchorPlan.anchor_map_sha===plan.anchor_map_sha,"receipt-binding");
  const {baseManifest,candidateManifest}=scopedManifests(all,anchorPlan.compact_plan);
  const partial={status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY" as const,protocol:"packet-anchor-bridge-v1" as const,
    task_id:scope.task_id,generation:scope.generation,session_id:scope.session_id,request_id:expected.request_id,
    packet_plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,scope_sha:scopeHash(scope),consent_sha:scope.consent_sha,
    file_set_sha:fileSetHash(scope),runtime_binding_sha:expected.runtime_binding_sha,dispatch_sha:expectedSha,receipt_sha:receiptSha,
    live_observation_sha:liveSha,raw_response_sha:completed.raw_response_sha,expanded_response_sha:anchorPlan.expanded_response_sha,
    anchor_map_sha:plan.anchor_map_sha,token_observation_sha:tokenSha,scoped_base_manifest_sha:hash(baseManifest),
    scoped_candidate_manifest_sha:hash(candidateManifest),reference_file_count:all.length-editable.length,anchor_plan:anchorPlan,
    usage:{kind:"actual" as const,outputTokens:claim.actualOutputTokens},completedMs:claim.completedMs,observedMs:claim.observedMs};
  return freeze({...partial,plan_sha:hash(partial)});
}
