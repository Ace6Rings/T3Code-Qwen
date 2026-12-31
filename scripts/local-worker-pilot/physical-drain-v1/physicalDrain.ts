/** Pure review-only physical drain association. No transport, auth, logging, dispatch or release authority. */
import {createHash} from "node:crypto";
import {types} from "node:util";
import type {Lease} from "../leaf-budget-v1/leafBudget.ts";
import type {DispatchBinding} from "../packet-bridge-v1/packetBridge.ts";
import type {AnchorDispatchBinding} from "../anchor-bridge-v1/packetBridge.ts";
type Digest=string;
type Binding=DispatchBinding|AnchorDispatchBinding;
/** Existing authorized transport must verify actual assignment of this physical request. */
export interface VerifiedAssignment {
  readonly binding:Binding;readonly lease:Lease;readonly exactAuthorizedLocalAssignment:true;
  readonly assignmentEvidenceSha:Digest;readonly engineInstanceSha:Digest;readonly engineGeneration:number;
  readonly transportEpochSha:Digest;readonly slot:number;readonly assignedSeq:number;readonly assignedHostMs:number;
}
/** Both event records must be authenticated by trusted transport, not a model/log/HTTP result.
 * Transport epoch identifies one ordered event sequence AND host monotonic clock domain.
 */
export interface VerifiedRelease {
  readonly binding:Binding;readonly lease:Lease;readonly assignmentEvidenceSha:Digest;
  readonly engineInstanceSha:Digest;readonly engineGeneration:number;readonly transportEpochSha:Digest;
  readonly slot:number;readonly assignedSeq:number;
  readonly exactPhysicalRequest:true;readonly oneUseAuthenticatedEvidence:true;
  readonly terminalOutcome:"completed-stop"|"cancelled"|"failed"|"engine-gone";
  readonly terminalSeq:number;readonly terminalHostMs:number;
  readonly releaseKind:"bdone-slot-released"|"original-generation-gone";
  readonly releaseSeq:number;readonly releaseHostMs:number;readonly observedHostMs:number;readonly releaseEvidenceSha:Digest;
  readonly confirmedSlotReleased:boolean;readonly confirmedOriginalGenerationGone:boolean;
}
export interface TrustedDrainBoundary {
  /** Authenticate an already assigned request using existing authority; never issue a new request. */
  verifyAssignment(opaque:unknown):VerifiedAssignment|null;
  /** Authenticate a unique release event for the exact prior physical assignment, not generic health/status. */
  takeVerifiedRelease(opaque:unknown):VerifiedRelease|null;
}
type Hold=Readonly<{status:"HOLD_LEASE";reason:"invalid-assignment"|"unknown-release"|"mismatch"|"clock"|"already-verified"}>;
/** Redacted private receipt. Does NOT settle ledger, permit another dispatch or accept a candidate. */
export interface DrainReceipt {
  readonly status:"PHYSICAL_DRAIN_EVIDENCE_ONLY";
  readonly dispatch_sha:Digest;readonly lease_generation_sha:Digest;readonly lease_seq:number;
  readonly assignment_evidence_sha:Digest;readonly release_evidence_sha:Digest;
  readonly engine_instance_sha:Digest;readonly engine_generation:number;readonly transport_epoch_sha:Digest;
  readonly slot:number;readonly assigned_seq:number;readonly terminal_seq:number;readonly release_seq:number;
  readonly assigned_host_ms:number;readonly terminal_host_ms:number;readonly release_host_ms:number;readonly observed_host_ms:number;
  readonly observed_lease_ms:number;readonly terminal_outcome:VerifiedRelease["terminalOutcome"];
  readonly release_kind:VerifiedRelease["releaseKind"];readonly late_for_lease:boolean;
  /** Even true does not imply usage, finish, code quality, claim or application authority. */
  readonly requires_failed_settlement:boolean;
}
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const digest=(x:unknown):x is Digest=>typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
const nat=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const pos=(x:unknown):x is number=>nat(x)&&x>0;
const id=(x:unknown)=>typeof x==="string"&&x.length<=80&&/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(x)&&!/[\r\n]/.test(x);
function exact(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
  if(typeof x!=="object"||x===null||types.isProxy(x)||Array.isArray(x))return false;
  if(Object.getPrototypeOf(x)!==Object.prototype&&Object.getPrototypeOf(x)!==null)return false;
  const d=Object.getOwnPropertyDescriptors(x);
  return Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable);
}
const dispatchKeys=["request_id","generation","session_id","scope_sha","packet_plan_sha","packet_sha","runtime_binding_sha","response_format","local_only","issued_at","expires_at"] as const;
const leaseKeys=["leafId","generation","seq","phase","effort","maxCompletionTokens","deadlineMs","issuedMs"] as const;
const assignmentKeys=["binding","lease","exactAuthorizedLocalAssignment","assignmentEvidenceSha","engineInstanceSha","engineGeneration","transportEpochSha","slot","assignedSeq","assignedHostMs"] as const;
const releaseKeys=["binding","lease","assignmentEvidenceSha","engineInstanceSha","engineGeneration","transportEpochSha","slot","assignedSeq",
  "exactPhysicalRequest","oneUseAuthenticatedEvidence","terminalOutcome","terminalSeq","terminalHostMs","releaseKind","releaseSeq","releaseHostMs","observedHostMs","releaseEvidenceSha","confirmedSlotReleased","confirmedOriginalGenerationGone"] as const;
function bindingHash(b:Binding):Digest|null{
  // Check descriptors before reading a possible discriminant; no accessors/proxies.
  const compact=exact(b,dispatchKeys),anchor=exact(b,[...dispatchKeys,"anchor_map_sha"]);
  if(!compact&&!anchor)return null;
  if(!id(b.request_id)||!id(b.session_id)||![b.generation,b.scope_sha,b.packet_plan_sha,b.packet_sha,b.runtime_binding_sha].every(digest)||
    b.local_only!==true||!pos(b.issued_at)||!pos(b.expires_at)||b.issued_at>=b.expires_at||b.expires_at>1e12)return null;
  if(compact?(b.response_format!=="raw-json"&&b.response_format!=="fenced-json"):(b.response_format!=="anchor-patch-v1"||!digest(b.anchor_map_sha)))return null;
  // Canonical existing bridge hash: flat fields sorted, no raw request or payload data in receipt.
  return sha(JSON.stringify(Object.fromEntries(Object.keys(b).sort().map(k=>[k,b[k as keyof Binding]]))));
}
function leaseValid(l:Lease):boolean{
  return exact(l,leaseKeys)&&Object.isFrozen(l)&&id(l.leafId)&&digest(l.generation)&&pos(l.seq)&&l.seq<=64&&
    (l.phase==="initial"||l.phase==="repair")&&["off","low","medium","high","xhigh"].includes(l.effort)&&
    pos(l.maxCompletionTokens)&&l.maxCompletionTokens<=1_000_000&&nat(l.issuedMs)&&nat(l.deadlineMs)&&l.deadlineMs>l.issuedMs;
}
function hold(reason:Hold["reason"]):Hold{return Object.freeze({status:"HOLD_LEASE",reason})}
type Prepared=Readonly<{status:"AWAIT_PHYSICAL_DRAIN";verifyRelease(opaque:unknown,nowLeaseMs:number):Hold|DrainReceipt}>;
/** Only for a prior already-authenticated, physically assigned request. No expiry implies release.
 * Independent parent lease clock and engine-host monotonic domain must never be compared.
 * Actual old-request drain can account a late/timeout lease, but cannot revive success.
 */
export function preparePhysicalDrain(binding:Binding,lease:Lease,assignmentProof:unknown,nowLeaseMs:number,
  boundary:TrustedDrainBoundary):Hold|Prepared{
  try{
    const dispatchSha=bindingHash(binding);
    if(!dispatchSha||!leaseValid(lease)||!nat(nowLeaseMs)||nowLeaseMs<lease.issuedMs||
      typeof boundary?.verifyAssignment!=="function"||typeof boundary.takeVerifiedRelease!=="function")return hold("invalid-assignment");
    const verifyAssignment=boundary.verifyAssignment,takeVerifiedRelease=boundary.takeVerifiedRelease;
    const a=verifyAssignment.call(boundary,assignmentProof);
    if(!a||!exact(a,assignmentKeys)||a.binding!==binding||a.lease!==lease||a.exactAuthorizedLocalAssignment!==true||
      bindingHash(binding)!==dispatchSha||!leaseValid(lease)||
      ![a.assignmentEvidenceSha,a.engineInstanceSha,a.transportEpochSha].every(digest)||!nat(a.engineGeneration)||
      !nat(a.slot)||a.slot>65535||!pos(a.assignedSeq)||!nat(a.assignedHostMs))return hold("invalid-assignment");
    // Store only exact normalized metadata; never keep opaque proof or raw response.
    const assignment=Object.freeze({assignmentEvidenceSha:a.assignmentEvidenceSha,engineInstanceSha:a.engineInstanceSha,
      engineGeneration:a.engineGeneration,transportEpochSha:a.transportEpochSha,slot:a.slot,assignedSeq:a.assignedSeq,
      assignedHostMs:a.assignedHostMs});
    let lastNow=nowLeaseMs,done=false,clockFailed=false;
    return Object.freeze({status:"AWAIT_PHYSICAL_DRAIN",verifyRelease(opaque:unknown,now:number):Hold|DrainReceipt{
      if(done)return hold("already-verified");
      if(clockFailed||!nat(now)||now<lastNow){clockFailed=true;return hold("clock")}
      lastNow=now;
      try{
        const r=takeVerifiedRelease.call(boundary,opaque);
        if(!r||!exact(r,releaseKeys))return hold("unknown-release");
        if(bindingHash(binding)!==dispatchSha||!leaseValid(lease)||r.binding!==binding||r.lease!==lease||
          r.exactPhysicalRequest!==true||r.oneUseAuthenticatedEvidence!==true||
          r.assignmentEvidenceSha!==assignment.assignmentEvidenceSha||r.engineInstanceSha!==assignment.engineInstanceSha||
          r.engineGeneration!==assignment.engineGeneration||r.transportEpochSha!==assignment.transportEpochSha||
          r.slot!==assignment.slot||r.assignedSeq!==assignment.assignedSeq)return hold("mismatch");
        if(!digest(r.releaseEvidenceSha)||r.releaseEvidenceSha===assignment.assignmentEvidenceSha||
          !pos(r.terminalSeq)||!pos(r.releaseSeq)||r.terminalSeq<=assignment.assignedSeq||r.releaseSeq<=r.terminalSeq||
          !nat(r.terminalHostMs)||!nat(r.releaseHostMs)||!nat(r.observedHostMs)||r.terminalHostMs<assignment.assignedHostMs||
          r.releaseHostMs<r.terminalHostMs||r.observedHostMs<r.releaseHostMs)return hold("mismatch");
        // BDONE alone is not a release; actual post-release confirmation required.
        // Gen-number change/timeouts/death intent alone are not proof old process gone.
        if(r.releaseKind==="bdone-slot-released"){
          if(r.confirmedSlotReleased!==true||r.confirmedOriginalGenerationGone!==false||
            !["completed-stop","cancelled","failed"].includes(r.terminalOutcome))return hold("mismatch");
        }else if(r.releaseKind==="original-generation-gone"){
          if(r.confirmedOriginalGenerationGone!==true||r.confirmedSlotReleased!==false||r.terminalOutcome!=="engine-gone")
            return hold("mismatch");
        }else return hold("unknown-release");
        done=true;
        const late=now>=lease.deadlineMs;
        return Object.freeze({status:"PHYSICAL_DRAIN_EVIDENCE_ONLY",dispatch_sha:dispatchSha,
          lease_generation_sha:lease.generation,lease_seq:lease.seq,assignment_evidence_sha:assignment.assignmentEvidenceSha,
          release_evidence_sha:r.releaseEvidenceSha,engine_instance_sha:assignment.engineInstanceSha,engine_generation:assignment.engineGeneration,
          transport_epoch_sha:assignment.transportEpochSha,slot:assignment.slot,assigned_seq:assignment.assignedSeq,
          terminal_seq:r.terminalSeq,release_seq:r.releaseSeq,assigned_host_ms:assignment.assignedHostMs,
          terminal_host_ms:r.terminalHostMs,release_host_ms:r.releaseHostMs,observed_host_ms:r.observedHostMs,observed_lease_ms:now,
          terminal_outcome:r.terminalOutcome,release_kind:r.releaseKind,late_for_lease:late,
          requires_failed_settlement:late||r.terminalOutcome!=="completed-stop"||r.releaseKind!=="bdone-slot-released"});
      }catch{return hold("unknown-release")}
    }});
  }catch{return hold("invalid-assignment")}
}
