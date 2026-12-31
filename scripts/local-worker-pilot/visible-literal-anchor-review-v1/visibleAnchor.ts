/** Pure private visible-output review only. No native/raw transport assertion, I/O, dispatch, lease or apply. */
import {createHash} from "node:crypto";
import {types,TextDecoder} from "node:util";
import {compileAnchorPatch,compileVisibleLiteralAnchorCandidate} from "./anchorPatch.ts";
import type {AnchorContract,AnchorPlan,LiteralAnchorCandidate} from "./anchorPatch.ts";
import type {BaseSnapshot} from "../packet-bridge-v1/compactPatch.ts";
export type VisibleAuthority=Omit<AnchorContract,"response_sha">;
export type VisibleMode="visible-raw-json"|"visible-one-json-fence";
const MAX_VISIBLE=65536;
const sha=(x:Buffer)=>createHash("sha256").update(x).digest("hex");
const digest=(x:unknown)=>typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
export interface VerifiedVisibleApproval {
  readonly authority:VisibleAuthority;readonly mode:VisibleMode;readonly visibleResponseSha:string;
  readonly explicitParentOptIn:true;readonly currentPrivateAuthority:true;readonly visibleOnly:true;
}
/** Existing trusted parent supplies actual opt-in, never worker output or native-looking receipt. */
export type VerifyVisibleApproval=(opaque:unknown)=>VerifiedVisibleApproval|null;
export interface VisibleAnchorReview {
  readonly status:"PRIVATE_VISIBLE_REVIEW_ONLY_NOT_NATIVE_OR_APPLY";
  readonly capture_source:"visible-only-native-provenance-unknown";
  readonly normalization:"none"|"one-whole-json-fence-removed";
  readonly visible_response_sha:string;readonly normalized_response_sha:string;
  readonly visible_response_bytes:number;readonly normalized_response_bytes:number;
  readonly anchor_map_sha:string;
  /** The inner compiler's raw_response_sha is its input (normalized visible bytes), NOT native raw. */
  readonly anchor_plan:AnchorPlan;
}
export class VisibleReviewError extends Error{
  readonly code:string;constructor(code:string){super(code);this.name="VisibleReviewError";this.code=code}
}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new VisibleReviewError(code)}
function exact(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
  if(typeof x!=="object"||x===null||types.isProxy(x)||Array.isArray(x))return false;
  if(Object.getPrototypeOf(x)!==Object.prototype&&Object.getPrototypeOf(x)!==null)return false;
  const d=Object.getOwnPropertyDescriptors(x);
  return Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable);
}
function visibleBytes(s:unknown):Buffer{
  req(typeof s==="string"&&s.length<=Math.ceil(MAX_VISIBLE/3)*4&&s.length%4===0,"size");
  const b=Buffer.from(s,"base64");req(b.length>0&&b.length<=MAX_VISIBLE&&b.toString("base64")===s,"encoding");return b;
}
function decode(b:Buffer):string{
  let s:string;try{s=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b)}catch{throw new VisibleReviewError("utf8")}
  req(Buffer.from(s,"utf8").equals(b)&&s.isWellFormed(),"utf8");
  const crlf=s.includes("\r\n"),lf=/(^|[^\r])\n/.test(s);
  req(!/\r(?!\n)/.test(s)&&!(crlf&&lf),"visible-newline");
  return s;
}
function normalize(text:string,mode:VisibleMode):Buffer{
  if(mode==="visible-raw-json")return Buffer.from(text,"utf8"); // no fence fallback
  req(mode==="visible-one-json-fence","mode");
  const fence="`".repeat(3),nl=text.includes("\r\n")?"\r\n":"\n";
  const start=fence+"json"+nl,end=nl+fence;
  // At most one final same-style EOL; no external trim, prose or extraction.
  const whole=text.endsWith(nl)?text.slice(0,-nl.length):text;
  req(whole.startsWith(start)&&whole.endsWith(end)&&whole.length>start.length+end.length,"whole-fence");
  const body=whole.slice(start.length,-end.length);
  req(!body.includes(fence),"multiple-or-ambiguous-fence");
  return Buffer.from(body,"utf8");
}
/** For private parent-visible candidate review ONLY. Never send result to native bridge/admission. */
export function reviewVisibleAnchor(authority:VisibleAuthority,bases:readonly BaseSnapshot[],mode:VisibleMode,
  visible_b64:string,visibleSha:string,proof:unknown,verifyParentApproval:VerifyVisibleApproval):VisibleAnchorReview{
  req(mode==="visible-raw-json"||mode==="visible-one-json-fence","mode");
  req(exact(authority,["protocol","task_id","generation","anchor_map_sha","allowed"])&&Object.isFrozen(authority)&&
    authority.protocol==="anchor-patch-v1"&&digest(authority.generation)&&digest(authority.anchor_map_sha),"authority");
  req(digest(visibleSha)&&typeof verifyParentApproval==="function","visible-approval");
  const visible=visibleBytes(visible_b64);req(sha(visible)===visibleSha,"visible-identity");
  const normalized=normalize(decode(visible),mode);
  req(normalized.length>0&&normalized.length<=MAX_VISIBLE,"size");
  let approved:VerifiedVisibleApproval|null;
  try{approved=verifyParentApproval(proof)}catch{throw new VisibleReviewError("visible-approval")}
  req(approved!==null&&exact(approved,["authority","mode","visibleResponseSha","explicitParentOptIn","currentPrivateAuthority","visibleOnly"])&&
    approved.authority===authority&&approved.mode===mode&&approved.visibleResponseSha===visibleSha&&
    approved.explicitParentOptIn===true&&approved.currentPrivateAuthority===true&&approved.visibleOnly===true,"visible-approval");
  const normalizedSha=sha(normalized);
  // Existing compiler independently validates pinned predeclared map, sources, byte/range/old hashes,
  // strict decoded JSON keys, every ID exactly once, size/newline/no-op and compact candidate.
  // response_sha below is custody of normalized visible input ONLY; no native receipt is constructed.
  const plan=compileAnchorPatch({protocol:authority.protocol,task_id:authority.task_id,generation:authority.generation,
    anchor_map_sha:authority.anchor_map_sha,allowed:authority.allowed,response_sha:normalizedSha},bases,normalized.toString("base64"));
  req(plan.raw_response_sha===normalizedSha&&plan.anchor_map_sha===authority.anchor_map_sha,"compiler-binding");
  return Object.freeze({status:"PRIVATE_VISIBLE_REVIEW_ONLY_NOT_NATIVE_OR_APPLY",capture_source:"visible-only-native-provenance-unknown",
    normalization:mode==="visible-raw-json"?"none":"one-whole-json-fence-removed",
    visible_response_sha:visibleSha,normalized_response_sha:normalizedSha,visible_response_bytes:visible.length,
    normalized_response_bytes:normalized.length,anchor_map_sha:authority.anchor_map_sha,anchor_plan:plan});
}

/** Explicit distinct RAW visible literal-only review. Never auto-fallback from raw/fence ID mode. */
export type LiteralVisibleMode="visible-all-anchor-old-text";
export interface VerifiedLiteralVisibleApproval {
  readonly authority:VisibleAuthority;readonly mode:LiteralVisibleMode;readonly visibleResponseSha:string;
  readonly explicitParentOptIn:true;readonly currentPrivateAuthority:true;readonly visibleOnly:true;
}
export interface LiteralVisibleReview extends LiteralAnchorCandidate {
  readonly status:"PRIVATE_VISIBLE_LITERAL_RECOVERY_REVIEW_ONLY_NOT_NATIVE_OR_APPLY";
  readonly capture_source:"visible-only-native-provenance-unknown";
  readonly normalization:"all-exact-old-text-to-authorized-anchor-ids";
  readonly visible_response_sha:string;readonly visible_response_bytes:number;readonly anchor_map_sha:string;
}
/** Private candidate only; separate trusted parent opt-in is mandatory. */
export function reviewVisibleLiteralAnchor(authority:VisibleAuthority,bases:readonly BaseSnapshot[],mode:LiteralVisibleMode,
  visible_b64:string,visibleSha:string,proof:unknown,
  verifyParentApproval:(opaque:unknown)=>VerifiedLiteralVisibleApproval|null):LiteralVisibleReview{
  req(mode==="visible-all-anchor-old-text","mode");
  req(exact(authority,["protocol","task_id","generation","anchor_map_sha","allowed"])&&Object.isFrozen(authority)&&
    authority.protocol==="anchor-patch-v1"&&digest(authority.generation)&&digest(authority.anchor_map_sha),"authority");
  req(digest(visibleSha)&&typeof verifyParentApproval==="function","visible-approval");
  const visible=visibleBytes(visible_b64);req(sha(visible)===visibleSha,"visible-identity");
  decode(visible); // strict UTF8 and physical LF/CRLF; no fence removal or trimming
  let approved:VerifiedLiteralVisibleApproval|null;
  try{approved=verifyParentApproval(proof)}catch{throw new VisibleReviewError("visible-approval")}
  req(approved!==null&&exact(approved,["authority","mode","visibleResponseSha","explicitParentOptIn","currentPrivateAuthority","visibleOnly"])&&
    approved.authority===authority&&approved.mode===mode&&approved.visibleResponseSha===visibleSha&&
    approved.explicitParentOptIn===true&&approved.currentPrivateAuthority===true&&approved.visibleOnly===true,"visible-approval");
  // Separate raw literal parser/strict anchored source validator; no native receipt.
  const candidate=compileVisibleLiteralAnchorCandidate({protocol:authority.protocol,task_id:authority.task_id,generation:authority.generation,
    anchor_map_sha:authority.anchor_map_sha,allowed:authority.allowed,response_sha:visibleSha},bases,visible.toString("base64"));
  return Object.freeze({status:"PRIVATE_VISIBLE_LITERAL_RECOVERY_REVIEW_ONLY_NOT_NATIVE_OR_APPLY",
    capture_source:"visible-only-native-provenance-unknown",normalization:"all-exact-old-text-to-authorized-anchor-ids",
    visible_response_sha:visibleSha,visible_response_bytes:visible.length,anchor_map_sha:authority.anchor_map_sha,...candidate});
}
