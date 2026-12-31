/** Pure guard prototype. Not a model caller, authority, transport, executor or bridge. */
type SHA = string;
export interface DispatchBinding {
  request_id:string; generation:SHA; session_id:string; scope_sha:SHA;
  packet_plan_sha:SHA; packet_sha:SHA; runtime_binding_sha:SHA;
  response_format:"raw-json"|"fenced-json"; local_only:true;
  issued_at:number; expires_at:number;
}
export interface Lease {
  leafId:string; generation:SHA; seq:number; phase:string; effort:string;
  maxCompletionTokens:number; deadlineMs:number; issuedMs:number;
}
export interface ResponseReceipt extends Omit<DispatchBinding,"issued_at"|"expires_at"> {
  status:"completed"; raw_response_sha:SHA; transport_evidence:SHA; completed_at:number;
}
type Target = Readonly<{providerID:string; modelID:string; variant:string|undefined;
  profile_sha:SHA; endpoint_sha:SHA; runtime_binding_sha:SHA}>;
type Limits = Readonly<{maxPacketBytes:number;maxInputTokens:number;maxOutputBytes:number}>;
type Admission = Readonly<{binding:DispatchBinding;lease:Lease;target:Target;limits:Limits;
  packetBytes:number;renderedInputTokens:number}>;
type Clocks = Readonly<{bridgeTime:number;monotonicMs:number}>;
/** Must be attested by the existing trusted host/bridge authority, NEVER a model response. */
type Ready = Readonly<{
  adapter:"dedicated-local-one-shot"|"experimental.generate.text";
  localAndFree:true; exactResolvedTarget:true; exactLeaseCurrent:true;
  onePhysicalAttempt:true; noRetry:true; noHistoryOrTools:true; noExternalActions:true;
  hardInputOutputDeadlineCaps:true; actualUsageAndFinish:true; physicalDrain:true;
  renderedInputTokens:number; packetBytes:number; packetSha:SHA;
  maxCompletionTokens:number; maxOutputBytes:number; deadlineMs:number;
  bridgeGeneration:SHA; leafGeneration:SHA;
}>;
/** Verified by trusted transport, not a model-authored receipt/log. Output bytes remain external. */
type NativeCompletion = Readonly<{
  binding:DispatchBinding; lease:Lease; target:Target;
  exactRequest:true; physicalAttempts:number; drained:true; noExternalActions:true;
  retry:false; cancelled:false; finish:"stop"|"length"|"tool"|"error"|"unknown";
  usage:{kind:"actual";outputTokens:number}|{kind:"unknown"};
  completedMs:number; completedAt:number; outputBytes:number;
  rawResponseSha:SHA; transportEvidence:SHA;
}>;
/** Existing bridge/leaf authority MUST supply these checks; this module cannot authenticate. */
export interface TrustedBoundary {
  verifyCurrent(a:Admission, now:Clocks): Ready|null;
  verifyCompletion(untrusted:unknown, a:Admission, now:Clocks): NativeCompletion|null;
}
type Refusal = Readonly<{ok:false;reason:"preflight"|"unsupported-adapter"|"closed"|"stale"|"unverified"|"incomplete";
  disposition:"not-dispatched"|"hold-until-trusted-drain"|"settle-existing-lease"}>;
type Final = Refusal|Readonly<{ok:true;receipt:ResponseReceipt;
  usage:{kind:"actual";outputTokens:number};completedMs:number;
  disposition:"compile-bridge-then-settle-existing-lease"}>;
const sha=(x:unknown):x is SHA=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const id=(x:unknown)=>typeof x==="string"&&x.length>0&&x.length<=256;
const pos=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const nat=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const bridgeTime=(x:unknown):x is number=>pos(x)&&x<=1e12;
const mono=nat; // Existing LeafBudget accepts only nonnegative safe integer monotonic ms.
const bridgeId=(x:unknown)=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
const common=["request_id","generation","session_id","scope_sha","packet_plan_sha","packet_sha","runtime_binding_sha","response_format","local_only"] as const;
const dispatchKeys=[...common,"issued_at","expires_at"] as const;
const leaf=["leafId","generation","seq","phase","effort","maxCompletionTokens","deadlineMs","issuedMs"] as const;
const targetKeys=["providerID","modelID","variant","profile_sha","endpoint_sha","runtime_binding_sha"] as const;
const limitKeys=["maxPacketBytes","maxInputTokens","maxOutputBytes"] as const;
const pick=<T extends object, K extends keyof T>(a:T,keys:readonly K[]):Readonly<Pick<T,K>>=>
  Object.freeze(Object.fromEntries(keys.map(k=>[k,a[k]])) as Pick<T,K>);
const same=<T extends object>(a:T,b:T,keys:readonly (keyof T)[])=>keys.every(k=>a[k]===b[k]);
function refusal(reason:Refusal["reason"], disposition:Refusal["disposition"]):Refusal {
  return Object.freeze({ok:false,reason,disposition});
}
function valid(a:Admission, now:Clocks):boolean {
  const {binding:b,lease:l,target:t,limits:m}=a;
  return bridgeTime(now.bridgeTime)&&mono(now.monotonicMs)&&bridgeId(b.request_id)&&bridgeId(b.session_id)&&sha(b.generation)&&
    [b.scope_sha,b.packet_plan_sha,b.packet_sha,b.runtime_binding_sha,t.profile_sha,t.endpoint_sha].every(sha)&&
    b.runtime_binding_sha===t.runtime_binding_sha&&b.local_only===true&&
    (b.response_format==="raw-json"||b.response_format==="fenced-json")&&
    bridgeTime(b.issued_at)&&bridgeTime(b.expires_at)&&b.issued_at<=now.bridgeTime&&now.bridgeTime<b.expires_at&&
    sha(l.generation)&&bridgeId(l.leafId)&&pos(l.seq)&&(l.phase==="initial"||l.phase==="repair")&&["off","low","medium","high","xhigh"].includes(l.effort)&&
    pos(l.maxCompletionTokens)&&mono(l.issuedMs)&&mono(l.deadlineMs)&&l.issuedMs<=now.monotonicMs&&now.monotonicMs<l.deadlineMs&&
    id(t.providerID)&&id(t.modelID)&&(t.variant===undefined||id(t.variant))&&
    pos(m.maxPacketBytes)&&pos(m.maxInputTokens)&&pos(m.maxOutputBytes)&&
    pos(a.packetBytes)&&a.packetBytes<=m.maxPacketBytes&&
    pos(a.renderedInputTokens)&&a.renderedInputTokens<=m.maxInputTokens;
}
function ready(r:Ready|null,a:Admission):boolean {
  return r!==null&&r.adapter==="dedicated-local-one-shot"&&
    r.localAndFree===true&&r.exactResolvedTarget===true&&r.exactLeaseCurrent===true&&
    r.onePhysicalAttempt===true&&r.noRetry===true&&r.noHistoryOrTools===true&&r.noExternalActions===true&&
    r.hardInputOutputDeadlineCaps===true&&r.actualUsageAndFinish===true&&r.physicalDrain===true&&
    r.renderedInputTokens===a.renderedInputTokens&&r.packetBytes===a.packetBytes&&
    r.packetSha===a.binding.packet_sha&&r.bridgeGeneration===a.binding.generation&&
    r.leafGeneration===a.lease.generation&&r.maxCompletionTokens===a.lease.maxCompletionTokens&&
    r.maxOutputBytes===a.limits.maxOutputBytes&&r.deadlineMs===a.lease.deadlineMs;
}
/**
 * Caller provides already-issued exact bridge binding and actual in-process leaf lease.
 * Closure retains original references and snapshots; no credentials, prompts, paths, output,
 * filesystem/network, authority creation, retries, invocation or direct apply.
 * Caller owns SINGLE dispatch and must not reuse this proposal after preflight.
 * Existing leaf/bridge authority must enforce globally unique one-use lease/dispatch.
 */
export function prepareTextOnly(a:Admission,now:Clocks,boundary:TrustedBoundary):
  Refusal|Readonly<{ok:true;finalize(evidence:unknown,now:Clocks):Final}> {
  try {
    if (!valid(a,now)) return refusal("preflight","not-dispatched");
    const r=boundary.verifyCurrent(a,now);
    if(r?.adapter==="experimental.generate.text") return refusal("unsupported-adapter","not-dispatched");
    if(!ready(r,a)) return refusal("preflight","not-dispatched");
    const binding=a.binding, lease=a.lease, target=a.target, limits=a.limits;
    const b=pick(binding,dispatchKeys),l=pick(lease,leaf),t=pick(target,targetKeys),m=pick(limits,limitKeys);
    const packetBytes=a.packetBytes,renderedInputTokens=a.renderedInputTokens;
    const admittedAt=now.bridgeTime,admittedMs=now.monotonicMs;
    let closed=false;
    return Object.freeze({ok:true as const, finalize(evidence:unknown, later:Clocks):Final {
      if(closed) return refusal("closed","hold-until-trusted-drain");
      closed=true; // one use, even if evidence malformed.
      let c:NativeCompletion|null=null;
      let provenDrain=false;
      try {
        // Authenticate evidence before classifying whether old lease can settle.
        c=boundary.verifyCompletion(evidence,a,later);
        provenDrain=c!==null&&c.drained===true&&c.exactRequest===true&&c.lease===lease&&
          same(c.binding,b,dispatchKeys)&&same(c.target,t,targetKeys);
        const disposition=provenDrain?"settle-existing-lease":"hold-until-trusted-drain";
        if(!c||!provenDrain) return refusal("unverified",disposition);
        // Exact object identity as well as immutable fields. Verify consent/live state again.
        if(a.binding!==binding||a.lease!==lease||a.target!==target||a.limits!==limits||
          !same(a.binding,b,dispatchKeys)||!same(a.lease,l,leaf)||!same(a.target,t,targetKeys)||!same(a.limits,m,limitKeys)||
          a.packetBytes!==packetBytes||a.renderedInputTokens!==renderedInputTokens||
          !valid(a,later)||later.bridgeTime<admittedAt||later.monotonicMs<admittedMs||
          !ready(boundary.verifyCurrent(a,later),a)) return refusal("stale",disposition);
        if(c.physicalAttempts!==1||c.retry!==false||c.cancelled!==false||c.noExternalActions!==true||
          c.finish!=="stop"||c.usage.kind!=="actual"||!pos(c.usage.outputTokens)||
          c.usage.outputTokens>l.maxCompletionTokens||!pos(c.outputBytes)||c.outputBytes>m.maxOutputBytes||
          !sha(c.rawResponseSha)||!sha(c.transportEvidence)||
          !mono(c.completedMs)||c.completedMs<admittedMs||c.completedMs>later.monotonicMs||c.completedMs>l.deadlineMs||
          !bridgeTime(c.completedAt)||c.completedAt<admittedAt||c.completedAt>later.bridgeTime||c.completedAt>=b.expires_at)
          return refusal("incomplete",disposition);
        return Object.freeze({ok:true as const,
          receipt:Object.freeze({...pick(b,common),status:"completed" as const,raw_response_sha:c.rawResponseSha,
            transport_evidence:c.transportEvidence,completed_at:c.completedAt}),
          usage:Object.freeze({kind:"actual" as const,outputTokens:c.usage.outputTokens}),
          completedMs:c.completedMs, disposition:"compile-bridge-then-settle-existing-lease" as const});
      } catch {
        return refusal("unverified",provenDrain?"settle-existing-lease":"hold-until-trusted-drain");
      }
    }});
  } catch { return refusal("preflight","not-dispatched"); }
}
