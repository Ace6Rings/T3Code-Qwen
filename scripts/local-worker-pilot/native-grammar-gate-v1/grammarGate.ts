/** Pure optional native grammar evidence guard. No model call, network, auth, grammar compiler or apply. */
import {createHash} from "node:crypto";
import {types} from "node:util";
import {isIssuedAnchorPacket,anchorMapForIssuedPlan} from "../anchor-bridge-v1/taskPacket.ts";
import type {AnchorPacketPlan} from "../anchor-bridge-v1/taskPacket.ts";
import type {AnchorDispatchBinding,AnchorResponseReceipt} from "../anchor-bridge-v1/packetBridge.ts";
import type {Lease} from "../leaf-budget-v1/leafBudget.ts";
import type {DrainReceipt} from "../physical-drain-v1/physicalDrain.ts";
type Digest=string;
type Target=Readonly<{providerID:string;modelID:string;variant:string|undefined;runtimeBindingSha:Digest;
  modelFingerprintSha:Digest;tokenizerSha:Digest;engineBuildSha:Digest;engineInstanceSha:Digest;engineGeneration:number}>;
export interface GrammarContext {
  readonly plan:AnchorPacketPlan;readonly binding:AnchorDispatchBinding;readonly lease:Lease;readonly target:Target;
}
export interface FormatDescriptor {
  readonly response_format:Readonly<Record<string,unknown>>;readonly formatSha:Digest;readonly schemaSha:Digest;
  readonly grammarGid:string;readonly anchorMapSha:Digest;
}
/** Existing authorized native transport must prove actual compile and no-fallback before dispatch. */
export interface VerifiedGrammarReady {
  readonly context:GrammarContext;readonly actualTarget:Target;readonly explicitOptIn:true;readonly mechanical:true;readonly exactAuthorizedLocalTarget:true;
  readonly currentAuthorization:true;readonly currentLease:true;readonly noHistoryToolsMcpOrExternalActions:true;
  readonly onePhysicalAttemptNoRetry:true;readonly hardCapsEnforced:true;readonly nativeFailClosedBeforeModel:true;
  readonly immediateActiveNoThinking:true;readonly rawStreamNoNormalization:true;
  readonly formatSha:Digest;readonly schemaSha:Digest;readonly grammarGid:string;readonly compileEvidenceSha:Digest;
  readonly observedLeaseMs:number;
}
/** Actual native activation/completion and existing authenticated transport/drain evidence, not model JSON. */
export interface VerifiedGrammarCompletion {
  readonly context:GrammarContext;readonly ready:VerifiedGrammarReady;readonly actualTarget:Target;readonly receipt:AnchorResponseReceipt;
  readonly currentAuthorization:true;readonly currentLease:true;readonly oneUseAuthenticatedCompletion:true;
  readonly exactAuthorizedLocalTarget:true;readonly actualNativeGrammarActive:true;readonly immediateActiveAllOutput:true;
  readonly noFallback:true;readonly noNormalizationOrRepair:true;readonly noHistoryToolsMcpOrExternalActions:true;
  readonly physicalAttempts:1;readonly noRetry:true;readonly hardCapsEnforced:true;readonly finish:"stop";
  readonly formatSha:Digest;readonly schemaSha:Digest;readonly grammarGid:string;readonly compileEvidenceSha:Digest;
  readonly activationEvidenceSha:Digest;readonly rawResponseSha:Digest;readonly rawResponseBytes:number;
  readonly actualOutputTokens:number;readonly drain:DrainReceipt;
}
export interface TrustedGrammarBoundary {
  verifyReady(proof:unknown,format:FormatDescriptor):VerifiedGrammarReady|null;
  verifyCompletion(proof:unknown):VerifiedGrammarCompletion|null;
}
type Block=Readonly<{status:"BLOCK_NATIVE_GRAMMAR";reason:"metadata"|"native-proof"|"completion-proof"|"receipt"|"drain"|"consumed"}>;
type Evidence=Readonly<{status:"NATIVE_GRAMMAR_EVIDENCE_ONLY";formatSha:Digest;schemaSha:Digest;grammarGid:string;
  compileEvidenceSha:Digest;activationEvidenceSha:Digest;rawResponseSha:Digest}>;
type Prepared=Readonly<{status:"NATIVE_GRAMMAR_READY_NOT_DISPATCH_AUTHORITY";format:FormatDescriptor;
  finalize(proof:unknown,nowLeaseMs:number):Block|Evidence}>;
const sha=(x:string)=>createHash("sha256").update(x).digest("hex");
const digest=(x:unknown):x is Digest=>typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
const nat=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const pos=(x:unknown):x is number=>nat(x)&&x>0;
const id=(x:unknown)=>typeof x==="string"&&x.length>0&&x.length<=256&&!/[\u0000-\u001f\u007f]/.test(x);
const bridgeId=(x:unknown)=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x);
const time=(x:unknown)=>pos(x)&&x<=1e12; // bridge logical time, not epoch ms or lease clock
function exact(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
  if(typeof x!=="object"||x===null||types.isProxy(x)||Array.isArray(x))return false;
  if(Object.getPrototypeOf(x)!==Object.prototype&&Object.getPrototypeOf(x)!==null)return false;
  const d=Object.getOwnPropertyDescriptors(x);
  return Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable);
}
function freeze<T>(x:T):T{if(x!==null&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x)}return x}
const common=["request_id","generation","session_id","scope_sha","packet_plan_sha","packet_sha","runtime_binding_sha","response_format","local_only","anchor_map_sha"] as const;
const dispatchKeys=[...common,"issued_at","expires_at"] as const;
const receiptKeys=[...common,"status","raw_response_sha","transport_evidence","completed_at"] as const;
const leaseKeys=["leafId","generation","seq","phase","effort","maxCompletionTokens","deadlineMs","issuedMs"] as const;
const targetKeys=["providerID","modelID","variant","runtimeBindingSha","modelFingerprintSha","tokenizerSha","engineBuildSha","engineInstanceSha","engineGeneration"] as const;
const readyKeys=["context","actualTarget","explicitOptIn","mechanical","exactAuthorizedLocalTarget","currentAuthorization","currentLease","noHistoryToolsMcpOrExternalActions",
  "onePhysicalAttemptNoRetry","hardCapsEnforced","nativeFailClosedBeforeModel","immediateActiveNoThinking","rawStreamNoNormalization",
  "formatSha","schemaSha","grammarGid","compileEvidenceSha","observedLeaseMs"] as const;
const completeKeys=["context","ready","actualTarget","receipt","currentAuthorization","currentLease","oneUseAuthenticatedCompletion","exactAuthorizedLocalTarget",
  "actualNativeGrammarActive","immediateActiveAllOutput","noFallback","noNormalizationOrRepair","noHistoryToolsMcpOrExternalActions",
  "physicalAttempts","noRetry","hardCapsEnforced","finish","formatSha","schemaSha","grammarGid","compileEvidenceSha",
  "activationEvidenceSha","rawResponseSha","rawResponseBytes","actualOutputTokens","drain"] as const;
const drainKeys=["status","dispatch_sha","lease_generation_sha","lease_seq","assignment_evidence_sha","release_evidence_sha",
  "engine_instance_sha","engine_generation","transport_epoch_sha","slot","assigned_seq","terminal_seq","release_seq",
  "assigned_host_ms","terminal_host_ms","release_host_ms","observed_host_ms","observed_lease_ms",
  "terminal_outcome","release_kind","late_for_lease","requires_failed_settlement"] as const;
const sameTarget=(actual:Target,expected:Target)=>exact(actual,targetKeys)&&Object.isFrozen(actual)&&
  targetKeys.every(k=>actual[k]===expected[k]);
const block=(reason:Block["reason"]):Block=>Object.freeze({status:"BLOCK_NATIVE_GRAMMAR",reason});
/** Fixed deterministic small schema from actual previously issued anchor packet only.
 * No paths, old source text, arbitrary worker schema or remote references.
 * Native compilation/support of *this exact schema* must still be proven.
 */
export function buildAnchorFormat(plan:AnchorPacketPlan):FormatDescriptor{
  if(!isIssuedAnchorPacket(plan))throw new TypeError("Unissued anchor plan");
  const ids=anchorMapForIssuedPlan(plan).flatMap(f=>f.anchors.map(a=>a.id));
  if(ids.length<1||ids.length>8||new Set(ids).size!==ids.length||!ids.every(x=>/^f[1-4]\.a[1-8]$/.test(x)))throw new TypeError("Invalid anchor namespace");
  const schema={type:"object",properties:{protocol:{type:"string",enum:["anchor-patch-v1"]},
    edits:{type:"array",items:{type:"object",properties:{anchor:{type:"string",enum:ids},replacement:{type:"string"}},
      required:["anchor","replacement"],additionalProperties:false},minItems:ids.length,maxItems:ids.length}},
    required:["protocol","edits"],additionalProperties:false};
  // ASCII-only keys and IDs; matches Python compact insertion-order JSON used by pinned structured.py.
  const schemaJson=JSON.stringify(schema);
  const format={type:"json_schema",json_schema:{name:"anchor_patch_v1",strict:true,schema}};
  return freeze({response_format:format,formatSha:sha(JSON.stringify(format)),schemaSha:sha(schemaJson),
    grammarGid:sha("json_schema:1:"+schemaJson).slice(0,16),anchorMapSha:plan.anchor_map_sha});
}
function validContext(c:unknown):c is GrammarContext{
  if(!exact(c,["plan","binding","lease","target"])||!Object.isFrozen(c))return false;
  const {plan:p,binding:b,lease:l,target:t}=c as unknown as GrammarContext;
  return isIssuedAnchorPacket(p)&&exact(b,dispatchKeys)&&Object.isFrozen(b)&&exact(l,leaseKeys)&&Object.isFrozen(l)&&
    exact(t,targetKeys)&&Object.isFrozen(t)&&bridgeId(b.request_id)&&bridgeId(b.session_id)&&
    [b.generation,b.scope_sha,b.packet_plan_sha,b.packet_sha,b.runtime_binding_sha,b.anchor_map_sha].every(digest)&&
    b.local_only===true&&b.response_format==="anchor-patch-v1"&&b.packet_plan_sha===p.plan_sha&&b.packet_sha===p.packet_sha&&
    b.scope_sha===p.scope_sha&&b.anchor_map_sha===p.anchor_map_sha&&time(b.issued_at)&&time(b.expires_at)&&b.issued_at<b.expires_at&&
    bridgeId(l.leafId)&&digest(l.generation)&&pos(l.seq)&&l.seq<=64&&(l.phase==="initial"||l.phase==="repair")&&
    l.effort==="off"&&pos(l.maxCompletionTokens)&&l.maxCompletionTokens<=1_000_000&&
    nat(l.issuedMs)&&nat(l.deadlineMs)&&l.deadlineMs>l.issuedMs&&
    id(t.providerID)&&id(t.modelID)&&(t.variant===undefined||id(t.variant))&&
    [t.runtimeBindingSha,t.modelFingerprintSha,t.tokenizerSha,t.engineBuildSha,t.engineInstanceSha].every(digest)&&
    t.runtimeBindingSha===b.runtime_binding_sha&&t.tokenizerSha===p.budget.tokenizer_sha&&nat(t.engineGeneration);
}
/** Existing ordinary or separately approved normalized lane unchanged; never fallback from require-native. */
export function prepareGrammarGate(mode:"ordinary"|"approved-normalized"|"require-native",context:unknown,proof:unknown,
  nowLeaseMs:number,boundary?:TrustedGrammarBoundary):Readonly<{status:"UNCHANGED_EXISTING_NON_NATIVE_LANE"}>|Block|Prepared{
  if(mode==="ordinary"||mode==="approved-normalized")return Object.freeze({status:"UNCHANGED_EXISTING_NON_NATIVE_LANE"});
  if(mode!=="require-native")return block("metadata");
  try{
    if(!validContext(context)||!nat(nowLeaseMs)||nowLeaseMs<context.lease.issuedMs||nowLeaseMs>=context.lease.deadlineMs||typeof boundary?.verifyReady!=="function"||typeof boundary.verifyCompletion!=="function")return block("metadata");
    const format=buildAnchorFormat(context.plan),verifyReady=boundary.verifyReady,verifyCompletion=boundary.verifyCompletion;
    const r=verifyReady.call(boundary,proof,format);
    if(!r||!exact(r,readyKeys)||!Object.isFrozen(r)||r.context!==context||!sameTarget(r.actualTarget,context.target)||r.explicitOptIn!==true||r.mechanical!==true||
      r.exactAuthorizedLocalTarget!==true||r.currentAuthorization!==true||r.currentLease!==true||
      r.noHistoryToolsMcpOrExternalActions!==true||r.onePhysicalAttemptNoRetry!==true||r.hardCapsEnforced!==true||
      r.nativeFailClosedBeforeModel!==true||r.immediateActiveNoThinking!==true||r.rawStreamNoNormalization!==true||
      r.formatSha!==format.formatSha||r.schemaSha!==format.schemaSha||r.grammarGid!==format.grammarGid||
      !digest(r.compileEvidenceSha)||!nat(r.observedLeaseMs)||r.observedLeaseMs<context.lease.issuedMs||
      r.observedLeaseMs>nowLeaseMs||nowLeaseMs-r.observedLeaseMs>1000)return block("native-proof");
    const b=context.binding,l=context.lease,t=context.target;
    const dispatchSha=sha(JSON.stringify(Object.fromEntries(Object.keys(b).sort().map(k=>[k,b[k as keyof AnchorDispatchBinding]]))));
    let consumed=false;
    return Object.freeze({status:"NATIVE_GRAMMAR_READY_NOT_DISPATCH_AUTHORITY",format,finalize(evidence:unknown,now:number):Block|Evidence{
      if(consumed)return block("consumed");consumed=true;
      try{
        // Existing authenticated transport must prove actual native activation AND completion, not model-produced JSON.
        if(!nat(now)||now<nowLeaseMs||now>=l.deadlineMs)return block("completion-proof");
        const c=verifyCompletion.call(boundary,evidence);
        if(!c||!exact(c,completeKeys)||c.context!==context||c.ready!==r||!sameTarget(c.actualTarget,t)||
          c.currentAuthorization!==true||c.currentLease!==true||c.oneUseAuthenticatedCompletion!==true||
          c.exactAuthorizedLocalTarget!==true||c.actualNativeGrammarActive!==true||c.immediateActiveAllOutput!==true||
          c.noFallback!==true||c.noNormalizationOrRepair!==true||c.noHistoryToolsMcpOrExternalActions!==true||
          c.physicalAttempts!==1||c.noRetry!==true||c.hardCapsEnforced!==true||c.finish!=="stop"||
          c.formatSha!==format.formatSha||c.schemaSha!==format.schemaSha||c.grammarGid!==format.grammarGid||
          c.compileEvidenceSha!==r.compileEvidenceSha||!digest(c.activationEvidenceSha)||c.activationEvidenceSha===r.compileEvidenceSha||
          !pos(c.actualOutputTokens)||c.actualOutputTokens>l.maxCompletionTokens||
          !pos(c.rawResponseBytes)||c.rawResponseBytes>65536||!digest(c.rawResponseSha))return block("completion-proof");
        const receipt=c.receipt;
        if(!exact(receipt,receiptKeys)||!common.every(k=>receipt[k]===b[k])||receipt.status!=="completed"||
          receipt.raw_response_sha!==c.rawResponseSha||!digest(receipt.transport_evidence)||!time(receipt.completed_at)||
          receipt.completed_at<b.issued_at||receipt.completed_at>=b.expires_at)return block("receipt");
        // DrainReceipt is not self-authenticating; existing boundary must authenticate actual prior physical evidence.
        const d=c.drain;
        if(!exact(d,drainKeys)||!Object.isFrozen(d)||d.status!=="PHYSICAL_DRAIN_EVIDENCE_ONLY"||d.dispatch_sha!==dispatchSha||
          d.lease_generation_sha!==l.generation||d.lease_seq!==l.seq||d.engine_instance_sha!==t.engineInstanceSha||
          d.engine_generation!==t.engineGeneration||d.terminal_outcome!=="completed-stop"||d.release_kind!=="bdone-slot-released"||
          d.late_for_lease!==false||d.requires_failed_settlement!==false||!nat(d.observed_lease_ms)||
          d.observed_lease_ms<nowLeaseMs||d.observed_lease_ms>now||d.observed_lease_ms>=l.deadlineMs||
          ![d.assignment_evidence_sha,d.release_evidence_sha,d.transport_epoch_sha].every(digest)||
          d.assignment_evidence_sha===d.release_evidence_sha||!nat(d.slot)||d.slot>65535||
          !pos(d.assigned_seq)||!pos(d.terminal_seq)||!pos(d.release_seq)||d.terminal_seq<=d.assigned_seq||d.release_seq<=d.terminal_seq||
          !nat(d.assigned_host_ms)||!nat(d.terminal_host_ms)||!nat(d.release_host_ms)||!nat(d.observed_host_ms)||
          d.terminal_host_ms<d.assigned_host_ms||d.release_host_ms<d.terminal_host_ms||d.observed_host_ms<d.release_host_ms)
          return block("drain");
        // No raw parser/acceptance/settlement here; existing bridge, lease and parent independent gates still mandatory.
        return Object.freeze({status:"NATIVE_GRAMMAR_EVIDENCE_ONLY",formatSha:format.formatSha,schemaSha:format.schemaSha,
          grammarGid:format.grammarGid,compileEvidenceSha:r.compileEvidenceSha,activationEvidenceSha:c.activationEvidenceSha,
          rawResponseSha:c.rawResponseSha});
      }catch{return block("completion-proof")}
    }});
  }catch{return block("metadata")}
}
