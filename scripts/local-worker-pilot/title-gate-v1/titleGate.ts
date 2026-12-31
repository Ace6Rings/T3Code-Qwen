/** Pure optional pre-prompt title evidence check. No title writer, model, network, auth or launch. */
import {createHash} from "node:crypto";
import {types} from "node:util";
type Digest=string;
/** Normalized immutable in-process app roster/current adapter turn metadata, not worker input. */
export interface WorkerTitleContext {
  readonly appThreadId:string;readonly parentThreadId:string;readonly providerThreadId:string;
  readonly providerInstanceId:string;readonly nativeSessionId:string;readonly nativeParentId:string|null;
  readonly attemptId:string;readonly title:string;readonly providerID:string;readonly modelID:string;
  readonly variant:string|undefined;
}
export interface VerifiedOptIn {
  readonly context:WorkerTitleContext;readonly explicitOptIn:true;readonly mechanical:true;readonly hiddenAppWorker:true;
  readonly localAndFree:true;readonly currentAuthorization:true;readonly titleDisclosureApproved:true;
  readonly packetSha:Digest;readonly generationSha:Digest;readonly runtimeBindingSha:Digest;
  readonly authorizationEvidenceSha:Digest;readonly titleSha:Digest;
}
export interface VerifiedTitleReadback {
  readonly context:WorkerTitleContext;readonly optIn:VerifiedOptIn;readonly currentAuthorization:true;readonly currentAttempt:true;
  readonly existingExclusiveOwner:true;readonly sameAuthenticatedProvider:true;
  readonly writeOutcome:"fulfilled"|"cached-skip"|"failed"|"timeout"|"unknown";
  readonly nativeSessionId:string;readonly nativeParentId:string|null;readonly nativeTitle:string|undefined;
  readonly providerID:string;readonly modelID:string;readonly variant:string|undefined;
  readonly providerInstanceId:string;readonly attemptId:string;readonly writeCompletedAtMs:number;readonly observedAtMs:number;
}
export interface TrustedTitleBoundary {
  /** Existing scheduler/authorization proof, not model-provided metadata. */
  verifyOptIn(proof:unknown):VerifiedOptIn|null;
  /** Existing writeTitle completion and actual authenticated session.get readback, not cached state. */
  verifyReadback(proof:unknown):VerifiedTitleReadback|null;
}
type Block=Readonly<{status:"BLOCK_OPTED_WORKER";reason:"metadata"|"title"|"readback"|"identity"|"stale"|"write"|"consumed"}>;
type Unchanged=Readonly<{status:"UNCHANGED_EXISTING_LIFECYCLE";reason:"ordinary"|"native-child"}>;
type Ready=Readonly<{status:"TITLE_VERIFIED_NOT_DISPATCH_AUTHORITY";titleSha:Digest}>;
type Prepare=Readonly<{status:"STRICT_EXISTING_TITLE";expectedTitle:string;
  confirm(readbackProof:unknown,nowMs:number):Block|Ready}>;
const MAX_READBACK_AGE_MS=1_000; // caller monotonic receipt age, not a cross-host timestamp
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const digest=(x:unknown):x is Digest=>typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
const bounded=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&x.length<=256&&!/[\u0000-\u001f\u007f]/.test(x);
const ms=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
function exact(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
  if(typeof x!=="object"||x===null||types.isProxy(x)||Array.isArray(x))return false;
  if(Object.getPrototypeOf(x)!==Object.prototype&&Object.getPrototypeOf(x)!==null)return false;
  const d=Object.getOwnPropertyDescriptors(x);
  return Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable);
}
const contextKeys=["appThreadId","parentThreadId","providerThreadId","providerInstanceId","nativeSessionId","nativeParentId","attemptId","title","providerID","modelID","variant"] as const;
const optKeys=["context","explicitOptIn","mechanical","hiddenAppWorker","localAndFree","currentAuthorization","titleDisclosureApproved","packetSha","generationSha","runtimeBindingSha","authorizationEvidenceSha","titleSha"] as const;
const readKeys=["context","optIn","currentAuthorization","currentAttempt","existingExclusiveOwner","sameAuthenticatedProvider","writeOutcome","nativeSessionId","nativeParentId","nativeTitle","providerID","modelID","variant","providerInstanceId","attemptId","writeCompletedAtMs","observedAtMs"] as const;
function validContext(c:unknown):c is WorkerTitleContext{
  if(!exact(c,contextKeys)||!Object.isFrozen(c))return false;
  return [c.appThreadId,c.parentThreadId,c.providerThreadId,c.providerInstanceId,c.nativeSessionId,c.attemptId,c.providerID,c.modelID].every(bounded)&&
    c.appThreadId!==c.parentThreadId&&(c.nativeParentId===null||bounded(c.nativeParentId)&&c.nativeParentId!==c.nativeSessionId)&&
    (c.variant===undefined||bounded(c.variant))&&typeof c.title==="string"&&c.title.length<=100;
}
function approvedTitle(t:unknown):t is string{
  return typeof t==="string"&&t.length>0&&t.length<=100&&t===t.trim()&&/^[\x20-\x7e]+$/.test(t)&&
    !/^(New session|Child session)(?: - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(t)&&
    !/^untitled$/i.test(t);
}
const block=(reason:Block["reason"]):Block=>Object.freeze({status:"BLOCK_OPTED_WORKER",reason});
/** Ordinary route never inspects metadata or proof. A true native child already avoids auto-title. */
export function prepareTitleGate(mode:"ordinary"|"mechanical-local-opt-in",context:unknown,optInProof:unknown,
  nowMs:number,boundary?:TrustedTitleBoundary):Unchanged|Block|Prepare{
  if(mode==="ordinary")return Object.freeze({status:"UNCHANGED_EXISTING_LIFECYCLE",reason:"ordinary"});
  if(mode!=="mechanical-local-opt-in")return block("metadata");
  try{
    if(!validContext(context)||!ms(nowMs)||typeof boundary?.verifyOptIn!=="function"||typeof boundary.verifyReadback!=="function")
      return block("metadata");
    // Capture trusted callback identities; no lookup of raw prompts/other sessions.
    const verifyOptIn=boundary.verifyOptIn,verifyReadback=boundary.verifyReadback;
    const opt=verifyOptIn.call(boundary,optInProof);
    if(!opt||!exact(opt,optKeys)||!Object.isFrozen(opt)||opt.context!==context||opt.explicitOptIn!==true||opt.mechanical!==true||
      opt.hiddenAppWorker!==true||opt.localAndFree!==true||opt.currentAuthorization!==true||opt.titleDisclosureApproved!==true||
      ![opt.packetSha,opt.generationSha,opt.runtimeBindingSha,opt.authorizationEvidenceSha,opt.titleSha].every(digest))return block("metadata");
    if(sha(context.title)!==opt.titleSha)return block("title");
    if(context.nativeParentId!==null)return Object.freeze({status:"UNCHANGED_EXISTING_LIFECYCLE",reason:"native-child"});
    if(!approvedTitle(context.title))return block("title");
    const titleSha=opt.titleSha,title=context.title;let consumed=false;
    return Object.freeze({status:"STRICT_EXISTING_TITLE",expectedTitle:title,confirm(proof:unknown,now:number):Block|Ready{
      if(consumed)return block("consumed");
      consumed=true; // one attempt; no retry or normal-title fallback here.
      try{
        if(!ms(now)||now<nowMs)return block("stale");
        const r=verifyReadback.call(boundary,proof);
        if(!r||!exact(r,readKeys)||r.context!==context||r.optIn!==opt||r.currentAuthorization!==true||r.currentAttempt!==true||
          r.existingExclusiveOwner!==true||r.sameAuthenticatedProvider!==true)return block("identity");
        if(r.writeOutcome!=="fulfilled"&&r.writeOutcome!=="cached-skip")return block("write");
        if(!ms(r.writeCompletedAtMs)||!ms(r.observedAtMs)||r.writeCompletedAtMs<nowMs||r.observedAtMs<r.writeCompletedAtMs||r.observedAtMs>now||now-r.observedAtMs>MAX_READBACK_AGE_MS)
          return block("stale");
        if(r.nativeSessionId!==context.nativeSessionId||r.nativeParentId!==context.nativeParentId||
          r.providerID!==context.providerID||r.modelID!==context.modelID||r.variant!==context.variant||
          r.providerInstanceId!==context.providerInstanceId||r.attemptId!==context.attemptId)return block("identity");
        if(!approvedTitle(r.nativeTitle)||r.nativeTitle!==title||sha(r.nativeTitle)!==titleSha)return block("readback");
        // Nothing launches here. Keep existing same-attempt lock/authorization through submit.
        return Object.freeze({status:"TITLE_VERIFIED_NOT_DISPATCH_AUTHORITY",titleSha});
      }catch{return block("readback")}
    }});
  }catch{return block("metadata")}
}
