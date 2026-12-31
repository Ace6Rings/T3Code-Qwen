/** Pure worker-only policy compiler: no disk/model/tool calls and no activation. */
import {createHash} from "node:crypto";
import {types} from "node:util";
type Digest=string;
type Effect="ask"|"deny"|"allow";
type Action="read"|"edit";
export interface Rule {readonly action:string;readonly resource:string;readonly effect:Effect}
export interface HardPolicy {readonly action:"tool.use";readonly resource:string;readonly effect:"deny"}
export interface Scope {
  readonly version:1;readonly dedicated_worker:true;readonly runtime_mode:"supervised";readonly read_mode:"ask"|"preserve-allowed";
  readonly tenant:string;readonly project:string;readonly owner:string;readonly task_id:string;
  readonly clone_id:string;readonly native_session_id:string;readonly generation:Digest;
  readonly host:string;readonly platform:"windows"|"posix";readonly root:string;
  readonly read:readonly string[];readonly edit:readonly string[];
}
export interface Consent {
  readonly scope_sha:Digest;readonly owner:string;readonly consent_sha:Digest;
  readonly issued_at:number;readonly expires_at:number;readonly revoked:false;
}
export interface NativeDecision {readonly action:Action;readonly path:string;readonly prior_effect:"allow"|"ask";readonly hard_effect:"allow";readonly file_evidence:Digest;readonly aliases_same_effect:true}
export interface Preflight {
  readonly scope_sha:Digest;readonly consent_sha:Digest;readonly original_rules_sha:Digest;
  readonly native_policy_sha:Digest;readonly native_evidence:Digest;
  readonly observed_at:number;readonly expires_at:number;
  readonly no_saved_or_session_grants:true;readonly isolated_existing_regular_files:true;
  readonly decisions:readonly NativeDecision[];
}
export interface Probe {readonly action:string;readonly resource:string;readonly expected:Effect}
export interface Plan {
  readonly scope:Scope;readonly scope_sha:Digest;readonly consent_sha:Digest;readonly native_policy_sha:Digest;
  readonly original_rules_sha:Digest;readonly evidence_sha:Digest;readonly file_set_sha:Digest;readonly issued_at:number;readonly expires_at:number;
  readonly session_rules:readonly Rule[];readonly optional_project_deny_mirror:readonly HardPolicy[];
  readonly required_probes:readonly Probe[];readonly plan_sha:Digest;
}
export interface Observation {
  readonly plan_sha:Digest;readonly scope_sha:Digest;readonly consent_sha:Digest;readonly native_policy_sha:Digest;
  readonly actual_session_rules_sha:Digest;readonly file_set_sha:Digest;readonly live_evidence:Digest;readonly observed_at:number;
  readonly revoked:false;readonly no_saved_or_session_grants:true;readonly results:readonly Probe[];
}
export class ScopeError extends Error {readonly code:string;constructor(code:string){super(code);this.code=code;this.name="ScopeError"}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new ScopeError(code)}
function obj(x:unknown,keys:readonly string[]):asserts x is Record<string,unknown>{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x));
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const d=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable));
}
function arr(x:unknown,max:number,min=0):asserts x is readonly unknown[]{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&Array.isArray(x)&&x.length>=min&&x.length<=max);
  req(Object.getPrototypeOf(x)===Array.prototype&&Reflect.ownKeys(x).length===x.length+1);
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));req(d&&Object.hasOwn(d,"value"))}
}
function id(x:unknown):asserts x is string{req(typeof x==="string"&&x.length<=80&&/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(x)&&!/[\r\n]/.test(x),"identity")}
function digest(x:unknown):asserts x is Digest{req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity")}
function time(x:unknown):asserts x is number{req(typeof x==="number"&&Number.isSafeInteger(x)&&x>=1&&x<=1e12,"time")}
function path(x:unknown,platform:Scope["platform"]):asserts x is string{
  req(typeof x==="string"&&x.length<=240,"path");
  // Accept only canonical strict ASCII absolute paths. Windows canonical spelling is lowercase.
  // No UNC, ADS, wildcard, control, ~8.3, "."/"..", trailing dot/space, device names.
  req(platform==="windows"?/^[a-z]:\//.test(x)&&x===x.toLowerCase():x.startsWith("/")&&!x.startsWith("//"),"path");
  const parts=x.slice(platform==="windows"?3:1).split("/");
  req(parts.length>=1&&parts.length<=24,"path");
  for(const p of parts){
    req(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(p)&&!/[\r\n]/.test(p)&&!p.endsWith("."),"path");
    req(platform!=="windows"||!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(p.split(".")[0]),"path");
  }
}
function sortedPaths(x:unknown,platform:Scope["platform"],root:string):asserts x is readonly string[]{
  arr(x,24);let previous="";
  for(const p of x){path(p,platform);req(p.startsWith(root+"/")&&p!==root&&p>previous,"scope");previous=p}
}
function validateScope(s:unknown):asserts s is Scope{
  obj(s,["version","dedicated_worker","runtime_mode","read_mode","tenant","project","owner","task_id","clone_id","native_session_id","generation","host","platform","root","read","edit"]);
  req(s.version===1&&s.dedicated_worker===true&&s.runtime_mode==="supervised"&&(s.read_mode==="ask"||s.read_mode==="preserve-allowed"),"authority");
  for(const k of ["tenant","project","owner","task_id","clone_id","native_session_id","host"])id(s[k]);digest(s.generation);
  req(s.platform==="windows"||s.platform==="posix","path");path(s.root,s.platform);
  sortedPaths(s.read,s.platform,s.root);sortedPaths(s.edit,s.platform,s.root);
  req(s.read.length+s.edit.length>=1&&s.read.length+s.edit.length<=32,"scope");
  req(s.read.every(p=>!p.endsWith("/"))&&s.edit.every(p=>s.read.includes(p)),"edit-requires-read");
}
function canonical(x:unknown):string{
  if(x===null||typeof x==="boolean"||typeof x==="number"||typeof x==="string")return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
function hash(x:unknown):Digest{return createHash("sha256").update(canonical(x),"utf8").digest("hex")}
function frozen<T>(x:T):T{if(x!==null&&typeof x==="object"){for(const v of Object.values(x))frozen(v);Object.freeze(x)}return x}
function copy<T>(x:T):T{return JSON.parse(canonical(x)) as T}
function validateRules(xs:unknown):asserts xs is readonly Rule[]{
  arr(xs,256);
  for(const r of xs){obj(r,["action","resource","effect"]);
    req(typeof r.action==="string"&&r.action.length>0&&r.action.length<=128&&!/[\x00-\x1f]/.test(r.action));
    req(typeof r.resource==="string"&&r.resource.length>0&&r.resource.length<=512&&!/[\x00-\x1f]/.test(r.resource));
    req(r.effect==="allow"||r.effect==="ask"||r.effect==="deny");
  }
}
export function scopeHash(s:Scope):Digest{validateScope(s);return hash(s)}
export function rulesHash(xs:readonly Rule[]):Digest{validateRules(xs);return hash(xs)}
function validateConsent(c:unknown,s:Scope,now:number):asserts c is Consent{
  obj(c,["scope_sha","owner","consent_sha","issued_at","expires_at","revoked"]);
  for(const k of ["scope_sha","consent_sha"])digest(c[k]);id(c.owner);
  time(c.issued_at);time(c.expires_at);
  req(c.owner===s.owner&&c.scope_sha===scopeHash(s)&&c.revoked===false&&c.issued_at<=now&&now<c.expires_at&&c.expires_at-c.issued_at<=3600,"consent");
}
const DENIED=Object.freeze(["shell","execute","glob","grep","subagent","skill","webfetch","websearch","external_directory"] as const);
function desired(s:Scope,readEffects:ReadonlyMap<string,Effect>):readonly Probe[]{
  const required:Probe[]=[];
  for(const p of s.read)required.push({action:"read",resource:p,expected:readEffects.get(p)!});
  for(const p of s.edit)required.push({action:"edit",resource:p,expected:"ask"});
  for(const p of s.read){
    const rel=p.slice(s.root.length+1);
    required.push({action:"read",resource:rel,expected:readEffects.get(p)!});
    if(!s.edit.includes(p))required.push({action:"edit",resource:p,expected:"deny"});
  }
  for(const p of s.edit)required.push({action:"edit",resource:p.slice(s.root.length+1),expected:"ask"});
  // Reserved synthetic probe path must never be part of granted paths.
  const other=s.root+"/scope_probe_forbidden.txt";
  req(!s.read.includes(other)&&!s.edit.includes(other),"probe-path");
  required.push({action:"read",resource:other,expected:"deny"},{action:"edit",resource:other,expected:"deny"},
    {action:"read",resource:"scope_probe_forbidden.txt",expected:"deny"},
    {action:"read",resource:s.root+"-outside/scope_probe_forbidden.txt",expected:"deny"});
  // The exact native resource forms must be tested by the real adapter; these are metadata cases, not actual calls.
  if(s.platform==="windows"){
    for(const p of s.read)required.push({action:"read",resource:p.toUpperCase().replaceAll("/","\\"),expected:readEffects.get(p)!});
    for(const p of s.edit)required.push({action:"edit",resource:p.toUpperCase().replaceAll("/","\\"),expected:"ask"});
  }
  for(const action of DENIED)required.push({action,resource:"*",expected:"deny"});
  required.push({action:"unlisted_probe_action",resource:"*",expected:"deny"});
  return required;
}
function gateKey(action:string,resource:string){return action+"\0"+resource}
function validateDecision(d:unknown,s:Scope):asserts d is NativeDecision{
  obj(d,["action","path","prior_effect","hard_effect","file_evidence","aliases_same_effect"]);
  req(d.action==="read"||d.action==="edit");path(d.path,s.platform);digest(d.file_evidence);
  req((d.prior_effect==="allow"||d.prior_effect==="ask")&&d.hard_effect==="allow","prior-denial");
  req(d.aliases_same_effect===true,"alias-policy");
}
const issued=new WeakSet<Plan>();
export function compileScope(s:Scope,c:Consent,prior_rules:readonly Rule[],pre:Preflight,now:number):Plan{
  time(now);validateScope(s);validateConsent(c,s,now);validateRules(prior_rules);
  req(prior_rules.length+s.read.length+s.edit.length+1<=256,"rules-limit");
  obj(pre,["scope_sha","consent_sha","original_rules_sha","native_policy_sha","native_evidence","observed_at","expires_at",
    "no_saved_or_session_grants","isolated_existing_regular_files","decisions"]);
  for(const k of ["scope_sha","consent_sha","original_rules_sha","native_policy_sha","native_evidence"])digest(pre[k]);
  time(pre.observed_at);time(pre.expires_at);
  req(pre.scope_sha===c.scope_sha&&pre.consent_sha===c.consent_sha&&pre.original_rules_sha===rulesHash(prior_rules),"stale");
  req(pre.observed_at<=now&&now<pre.expires_at&&pre.expires_at-pre.observed_at<=60,"stale");
  req(pre.no_saved_or_session_grants===true&&pre.isolated_existing_regular_files===true,"authority");
  arr(pre.decisions,32,1);
  const want=new Set([...s.read.map(p=>gateKey("read",p)),...s.edit.map(p=>gateKey("edit",p))]);
  const readEffects=new Map<string,Effect>(),fileEvidence=new Map<string,Digest>();
  for(const d of pre.decisions){
    validateDecision(d,s);req(want.delete(gateKey(d.action,d.path)),"decision-set");
    const prior=fileEvidence.get(d.path);
    req(prior===undefined||prior===d.file_evidence,"file-evidence-mismatch");
    fileEvidence.set(d.path,d.file_evidence);
    if(d.action==="read")readEffects.set(d.path,s.read_mode==="preserve-allowed"&&d.prior_effect==="allow"?"allow":"ask");
  }
  req(want.size===0,"decision-set");
  const overlay:Rule[]=[{action:"*",resource:"*",effect:"deny"}];
  for(const p of s.read)overlay.push({action:"read",resource:p,effect:readEffects.get(p)!});
  for(const p of s.edit)overlay.push({action:"edit",resource:p,effect:"ask"});
  // Deny-only hard mirror: scoped to a dedicated disposable project ONLY. Cannot hide schemas by itself.
  // Does not implement path-specific allowlist; final session rules do. No policy allow statement.
  const mirror:HardPolicy[]=DENIED.map(action=>({action:"tool.use",resource:action+":*",effect:"deny"}));
  const file_set_sha=hash([...fileEvidence].sort(([a],[b])=>a<b?-1:a>b?1:0));
  const partial={scope:copy(s),scope_sha:c.scope_sha,consent_sha:c.consent_sha,native_policy_sha:pre.native_policy_sha,file_set_sha,
    original_rules_sha:pre.original_rules_sha,evidence_sha:hash(pre),issued_at:now,expires_at:Math.min(c.expires_at,pre.expires_at),
    session_rules:[...copy(prior_rules),...overlay],optional_project_deny_mirror:mirror,required_probes:desired(s,readEffects)};
  const p=frozen({...partial,plan_sha:hash(partial)});issued.add(p);return p;
}
export function verifyProbe(plan:Plan,obs:Observation,now:number):{readonly status:"PROBE_MATCHED_NOT_DISPATCH_AUTHORITY";readonly plan_sha:Digest}{
  time(now);req(typeof plan==="object"&&plan!==null&&!types.isProxy(plan)&&issued.has(plan),"plan");
  req(now<plan.expires_at,"expired");
  obj(obs,["plan_sha","scope_sha","consent_sha","native_policy_sha","actual_session_rules_sha","file_set_sha","live_evidence","observed_at","revoked","no_saved_or_session_grants","results"]);
  for(const k of ["plan_sha","scope_sha","consent_sha","native_policy_sha","actual_session_rules_sha","file_set_sha","live_evidence"])digest(obs[k]);
  time(obs.observed_at);
  req(obs.plan_sha===plan.plan_sha&&obs.scope_sha===plan.scope_sha&&obs.consent_sha===plan.consent_sha&&obs.native_policy_sha===plan.native_policy_sha
    &&obs.actual_session_rules_sha===rulesHash(plan.session_rules)&&obs.file_set_sha===plan.file_set_sha,"stale");
  req(obs.revoked===false&&obs.no_saved_or_session_grants===true&&plan.issued_at<=obs.observed_at&&obs.observed_at<=now&&now-obs.observed_at<=5,"stale");
  arr(obs.results,128,1);
  // An observation is caller attestation, NOT proof; all native decisions must be evaluated, without executing tools.
  const need=new Map(plan.required_probes.map(p=>[gateKey(p.action,p.resource),p.expected]));
  for(const r of obs.results){obj(r,["action","resource","expected"]);req(typeof r.action==="string"&&r.action.length>=1&&r.action.length<=128&&!/[\x00-\x1f]/.test(r.action)
      &&typeof r.resource==="string"&&r.resource.length>=1&&r.resource.length<=512&&!/[\x00-\x1f]/.test(r.resource),"probe-shape");
    const k=gateKey(r.action,r.resource);req(need.has(k)&&need.get(k)===r.expected,"probe");need.delete(k)}
  req(!need.size,"probe");
  return Object.freeze({status:"PROBE_MATCHED_NOT_DISPATCH_AUTHORITY",plan_sha:plan.plan_sha});
}
