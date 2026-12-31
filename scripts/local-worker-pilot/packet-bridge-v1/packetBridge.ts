/** Pure opt-in parent packet -> private compact-patch-v2 plan. No I/O or dispatch/apply authority. */
import {createHash} from "node:crypto";
import {types} from "node:util";
import {assemblePacket,verifyPacketBudget,scopeHash,fileSetHash} from "./taskPacket.ts";
import type {Scope,Snapshot,ParentContract,Observation,TokenObservation,PacketPlan} from "./taskPacket.ts";
import {compilePatch,decodeCompactResponse} from "./compactPatch.ts";
import type {Contract,PatchPlan} from "./compactPatch.ts";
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
function common(x:Record<string,unknown>):void{
  id(x.request_id);id(x.session_id);
  for(const k of ["generation","scope_sha","packet_plan_sha","packet_sha","runtime_binding_sha"])digest(x[k]);
  req(x.response_format==="raw-json"||x.response_format==="fenced-json","format");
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
/** Caller must authenticate dispatch/receipt and claim request once under a durable ledger outside this module.
 * Input plan must be issued by the imported, reviewed packet assembler in this process.
 * This function does not execute, approve, integrate, or write anything.
 */
export function compilePacketBridge(plan:PacketPlan,scope:Scope,snapshots:readonly Snapshot[],parent:ParentContract,
  live:Observation,token:TokenObservation,expected:DispatchBinding,completed:ResponseReceipt,response_b64:string,now:number):BridgePlan{
  time(now);
  // Validates original issued immutable plan identity, fresh scope/consent/evidence and exact tokenizer observation.
  verifyPacketBudget(plan,scope,live,now,token);
  req(plan.alias_translation_required===true,"namespace");
  dispatch(expected);receipt(completed);
  for(const k of COMMON)req(expected[k]===completed[k],"receipt-binding");
  req(expected.generation===scope.generation&&expected.session_id===scope.session_id&&expected.scope_sha===scopeHash(scope)
    &&expected.packet_plan_sha===plan.plan_sha&&expected.packet_sha===plan.packet_sha,"dispatch-binding");
  req(scope.issued_at<=expected.issued_at&&expected.issued_at<=completed.completed_at&&completed.completed_at<=now
    &&now<expected.expires_at&&expected.expires_at<=scope.expires_at,"stale");
  // Reassemble from ALL currently supplied snapshots, including reference-only files.
  // Observation may change; compare invariant packet and private handoff rather than fresh plan digest.
  const current=assemblePacket(scope,snapshots,parent,plan.budget,live,now);
  req(current.packet_sha===plan.packet_sha&&current.scope_sha===plan.scope_sha&&current.file_set_sha===plan.file_set_sha
    &&canonical(current.private_handoff)===canonical(plan.private_handoff),"packet-drift");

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
  const baseManifest:Record<string,string>=Object.create(null),candidateManifest:Record<string,string>=Object.create(null);
  const changed=new Map(compact.files.map(f=>[f.path,f]));
  for(const f of all){
    const change=changed.get(f.path);
    req(!change||byPath.has(f.path)&&change.base_sha===f.base_sha,"compiled-scope");
    baseManifest[f.path]=f.base_sha;candidateManifest[f.path]=change?.candidate_sha??f.base_sha;
    changed.delete(f.path);
  }
  req(changed.size===0,"compiled-scope");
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
