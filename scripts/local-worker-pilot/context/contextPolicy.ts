/** Pure metadata-only resident context policy; no model, tokenizer, I/O or restart. */
import { createHash } from "node:crypto";
import { types } from "node:util";

export const TIERS = Object.freeze([8192, 16384, 32768, 65536, 131072] as const);
const MAX_CHUNKS=256;
type Digest=string;
type Pair=readonly [string,string];
export interface Identity {
  readonly tenant:string; readonly project:string; readonly host:string;
  readonly model_sha:Digest; readonly runtime_sha:Digest; readonly template_sha:Digest;
  readonly tokenizer_sha:Digest; readonly session:string;
}
export interface Resident {
  readonly identity:Identity; readonly max_context:number; readonly max_output:number;
  readonly consent_evidence:Digest; readonly capacity_evidence:Digest;
  readonly observed_at:number; readonly valid_until:number; readonly local:true;
  readonly prefill_tps:number|null; readonly perf_observed_at:number|null; readonly perf_valid_until:number|null;
}
export type Kind="system"|"tools"|"contract"|"map"|"file"|"history"|"checkpoint"|"receipt"|"user";
export interface Chunk {
  readonly id:string; readonly kind:Kind; readonly content_sha:Digest;
  readonly tenant:string; readonly project:string; readonly trust:"instruction"|"data";
  readonly allowed:boolean; readonly required:boolean; readonly pinned:boolean; readonly prefix:boolean;
  readonly deps:readonly string[]; readonly priority:number;
  readonly actual_tokens:number|null; readonly tokenizer_sha:Digest|null; readonly count_evidence:Digest|null;
  readonly estimated_tokens:number|null;
}
export interface Request {
  readonly mode:"peer"|"daily"; readonly identity:Identity; readonly output_reserve:number;
  readonly pins:readonly string[]; readonly explicit_tier:number|null;
  readonly stable_prefix_sha:Digest|null; readonly current_turn_id:string|null;
}
export interface Cache {
  readonly identity:Identity; readonly prefix_sha:Digest; readonly cached_tokens:number;
  readonly observed_at:number; readonly valid_until:number;
}
export interface Plan {
  readonly status:"NEEDS_CONTEXT"|"READY_FOR_RENDER"; readonly reason:string;
  readonly selected:readonly string[]; readonly omitted:readonly Pair[];
  readonly tier:number; readonly resident_max:number; readonly counted_input:number;
  readonly output_reserve:number; readonly safety_margin:number; readonly prefix_sha:Digest;
  readonly cache_credit:number; readonly prefill_ms_estimate:number|null;
  readonly input_fingerprint:Digest; readonly valid_until:number;
}
export interface RenderObservation {
  readonly plan_sha:Digest; readonly prompt_sha:Digest; readonly tokenizer_sha:Digest;
  readonly resident_identity:Identity; readonly actual_prompt_tokens:number;
  readonly rendered_chunks:readonly Pair[]; readonly serialized_prefix_sha:Digest|null;
  readonly output_reserve:number; readonly evidence:Digest;
}
export interface AllocationInput {
  readonly request:Request; readonly resident:Resident; readonly chunks:readonly Chunk[];
  readonly now:number; readonly cache:Cache|null;
}
export type RenderGateResult =
  {readonly status:"NEEDS_CONTEXT"; readonly reason:string} |
  {readonly status:"READY"; readonly plan_sha:Digest; readonly prompt_sha:Digest;
   readonly actual_prompt_tokens:number; readonly output_reserve:number; readonly safety_margin:number;
   readonly request_tier:number; readonly resident_max:number; readonly no_restart:true};

export class PolicyError extends Error {
  readonly code:string;
  constructor(code:string){super(code);this.name="PolicyError";this.code=code;}
}
function req(ok:unknown,code="context"): asserts ok {
  if(!ok) throw new PolicyError(code);
}
function obj(x:unknown,keys:readonly string[]): asserts x is Record<string,unknown> {
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x),"schema");
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null,"schema");
  const ds=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(ds).length===keys.length&&keys.every(k=>Object.hasOwn(ds,k)
    &&Object.hasOwn(ds[k],"value")&&ds[k].enumerable),"schema");
}
function int(x:unknown,min:number,max:number): asserts x is number {
  req(typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=max,"number");
}
function id(x:unknown): asserts x is string {
  req(typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x),"identity");
}
function digest(x:unknown): asserts x is Digest {
  req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity");
}
function bool(x:unknown): asserts x is boolean {req(typeof x==="boolean","schema");}
function arr(x:unknown,max:number,min=0): asserts x is readonly unknown[] {
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&Array.isArray(x)&&x.length>=min&&x.length<=max,"schema");
  // Sparse arrays, custom keys/accessors and array subclasses are not wire metadata.
  req(Object.getPrototypeOf(x)===Array.prototype&&Reflect.ownKeys(x).length===x.length+1,"schema");
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));req(d&&Object.hasOwn(d,"value"),"schema");}
}
function ids(x:unknown,max=MAX_CHUNKS): asserts x is readonly string[] {
  arr(x,max);for(const v of x)id(v);req(new Set(x).size===x.length,"dependency");
}
function nullableDigest(x:unknown){if(x!==null)digest(x);}
function identity(x:unknown): asserts x is Identity {
  obj(x,["tenant","project","host","model_sha","runtime_sha","template_sha","tokenizer_sha","session"]);
  for(const k of ["tenant","project","host","session"])id(x[k]);
  for(const k of ["model_sha","runtime_sha","template_sha","tokenizer_sha"])digest(x[k]);
}
function resident(x:unknown): asserts x is Resident {
  obj(x,["identity","max_context","max_output","consent_evidence","capacity_evidence","observed_at","valid_until",
    "local","prefill_tps","perf_observed_at","perf_valid_until"]);
  identity(x.identity);req(x.local===true,"authority");
  int(x.max_context,8192,131072);int(x.max_output,64,8192);
  digest(x.consent_evidence);digest(x.capacity_evidence);
  int(x.observed_at,1,1e12);int(x.valid_until,x.observed_at+1,1e12);
  if(x.prefill_tps===null)req(x.perf_observed_at===null&&x.perf_valid_until===null,"schema");
  else{int(x.prefill_tps,1,1e6);int(x.perf_observed_at,1,1e12);int(x.perf_valid_until,x.perf_observed_at+1,1e12);}
}
function chunk(x:unknown): asserts x is Chunk {
  obj(x,["id","kind","content_sha","tenant","project","trust","allowed","required","pinned","prefix",
    "deps","priority","actual_tokens","tokenizer_sha","count_evidence","estimated_tokens"]);
  id(x.id);id(x.tenant);id(x.project);digest(x.content_sha);
  req(["system","tools","contract","map","file","history","checkpoint","receipt","user"].includes(x.kind as string),"schema");
  req(x.trust==="instruction"||x.trust==="data","authority");
  for(const k of ["allowed","required","pinned","prefix"])bool(x[k]);
  ids(x.deps,32);req(!x.deps.includes(x.id),"dependency");int(x.priority,0,1000);
  if(["system","tools","contract"].includes(x.kind as string))req(x.required===true&&x.trust==="instruction","authority");
  if(["map","file","history","checkpoint","receipt"].includes(x.kind as string))req(x.trust==="data","authority");
  if(x.prefix)req(x.required===true&&x.trust==="instruction","authority");
  if(x.actual_tokens===null)req(x.tokenizer_sha===null&&x.count_evidence===null,"count");
  else{int(x.actual_tokens,0,1e7);digest(x.tokenizer_sha);digest(x.count_evidence);}
  if(x.estimated_tokens!==null)int(x.estimated_tokens,0,1e7);
}
function request(x:unknown): asserts x is Request {
  obj(x,["mode","identity","output_reserve","pins","explicit_tier","stable_prefix_sha","current_turn_id"]);
  req(x.mode==="peer"||x.mode==="daily","authority");identity(x.identity);
  int(x.output_reserve,64,8192);ids(x.pins);
  req(x.explicit_tier===null||TIERS.includes(x.explicit_tier as (typeof TIERS)[number]),"tier");
  nullableDigest(x.stable_prefix_sha);if(x.current_turn_id!==null)id(x.current_turn_id);
}
function cache(x:unknown): asserts x is Cache {
  obj(x,["identity","prefix_sha","cached_tokens","observed_at","valid_until"]);
  identity(x.identity);digest(x.prefix_sha);int(x.cached_tokens,0,131072);
  int(x.observed_at,1,1e12);int(x.valid_until,x.observed_at+1,1e12);
}
function pairs(x:unknown,hashValues:boolean): asserts x is readonly Pair[] {
  arr(x,MAX_CHUNKS);const seen=new Set();
  for(const e of x){arr(e,2,2);id(e[0]);req(!seen.has(e[0]),"identity");seen.add(e[0]);
    if(hashValues)digest(e[1]);else req(typeof e[1]==="string"&&e[1].length<=80,"schema");}
}
function planShape(x:unknown): asserts x is Plan {
  obj(x,["status","reason","selected","omitted","tier","resident_max","counted_input","output_reserve","safety_margin",
    "prefix_sha","cache_credit","prefill_ms_estimate","input_fingerprint","valid_until"]);
  req(x.status==="READY_FOR_RENDER"||x.status==="NEEDS_CONTEXT","schema");
  req(typeof x.reason==="string"&&x.reason.length<=80,"schema");ids(x.selected);pairs(x.omitted,false);
  req(x.tier===0||TIERS.includes(x.tier as (typeof TIERS)[number]),"tier");
  int(x.resident_max,8192,131072);int(x.counted_input,0,131072);int(x.output_reserve,64,8192);
  int(x.safety_margin,0,131072);digest(x.prefix_sha);digest(x.input_fingerprint);
  int(x.cache_credit,0,131072);if(x.prefill_ms_estimate!==null)int(x.prefill_ms_estimate,0,131072000);
  int(x.valid_until,1,1e12);
}
function observation(x:unknown): asserts x is RenderObservation {
  obj(x,["plan_sha","prompt_sha","tokenizer_sha","resident_identity","actual_prompt_tokens","rendered_chunks",
    "serialized_prefix_sha","output_reserve","evidence"]);
  for(const k of ["plan_sha","prompt_sha","tokenizer_sha","evidence"])digest(x[k]);
  identity(x.resident_identity);int(x.actual_prompt_tokens,1,1e7);
  pairs(x.rendered_chunks,true);req(x.rendered_chunks.length>0);nullableDigest(x.serialized_prefix_sha);
  int(x.output_reserve,64,8192);
}
function input(x:unknown): asserts x is AllocationInput {
  obj(x,["request","resident","chunks","now","cache"]);
  request(x.request);resident(x.resident);arr(x.chunks,MAX_CHUNKS,1);
  for(const c of x.chunks)chunk(c);int(x.now,1,1e12);if(x.cache!==null)cache(x.cache);
}
function canonical(x:unknown):string {
  if(x===null||typeof x==="string"||typeof x==="boolean"||typeof x==="number")return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;
  return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
// All wire primitives under validated schemas are ASCII IDs, enums or SHA strings,
// integers and null. This matches reviewed Python canonical JSON for this schema.
function hash(x:unknown):Digest {return createHash("sha256").update(canonical(x),"utf8").digest("hex");}
function equal(a:unknown,b:unknown):boolean{return canonical(a)===canonical(b);}
export function safetyMargin(tier:number):number {return Math.max(256,Math.ceil(tier/50));}
export function planHash(p:Plan):Digest {
  planShape(p);
  const {cache_credit:_,prefill_ms_estimate:__,...binding}=p;
  return hash(binding);
}
function freezePlan(p:Plan):Plan {
  return Object.freeze({...p,selected:Object.freeze([...p.selected]),
    omitted:Object.freeze(p.omitted.map(e=>Object.freeze([...e] as [string,string])))});
}

export function allocate(value:AllocationInput):Plan {
  input(value);
  const {request:r,resident:h,chunks,now,cache:c}=value;
  const byId=new Map(chunks.map(x=>[x.id,x]));req(byId.size===chunks.length,"dependency");
  const seen=new Set<string>();let prefixEnd=false;
  for(const x of chunks){
    req(x.deps.every(d=>seen.has(d)),"dependency");seen.add(x.id);
    if(x.prefix)req(!prefixEnd,"prefix");else prefixEnd=true;
  }
  const {prefill_tps:_,perf_observed_at:__,perf_valid_until:___,...residentBinding}=h;
  const key=hash({request:r,resident:residentBinding,chunks});
  const fail=(reason:string,omitted:readonly Pair[]=[]):Plan=>freezePlan({
    status:"NEEDS_CONTEXT",reason,selected:[],omitted,tier:0,resident_max:h.max_context,
    counted_input:0,output_reserve:r.output_reserve,safety_margin:0,prefix_sha:hash([]),
    cache_credit:0,prefill_ms_estimate:null,input_fingerprint:key,valid_until:h.valid_until});
  if(!equal(h.identity,r.identity))return fail("resident-identity-mismatch");
  if(!(h.observed_at<=now&&now<h.valid_until))return fail("stale-capacity");
  if(r.output_reserve>h.max_output)return fail("output-reserve-unavailable");
  let tiers:number[]=TIERS.filter(t=>t<=h.max_context);
  if(r.explicit_tier!==null){
    if(!tiers.includes(r.explicit_tier))return fail("explicit-tier-unavailable");tiers=[r.explicit_tier];
  }
  if(!r.pins.every(k=>byId.has(k)))return fail("missing-user-pin");
  if(!chunks.some(x=>x.kind==="system"&&x.required))return fail("missing-system");
  if(r.mode==="daily"||r.current_turn_id!==null){
    const x=r.current_turn_id===null?undefined:byId.get(r.current_turn_id);
    if(!x||x.kind!=="user"||x.trust!=="instruction"||!x.required)return fail("missing-required-current-turn");
  }
  if(r.mode==="peer"&&!chunks.some(x=>x.kind==="contract"&&x.required))return fail("missing-task-contract");
  const pins=new Set(r.pins);
  function why(x:Chunk):string {
    if(!x.allowed||x.tenant!==r.identity.tenant||x.project!==r.identity.project)return "scope-or-permission";
    if(x.actual_tokens===null)return x.estimated_tokens!==null?"estimated-only":"missing-count";
    if(x.actual_tokens===0&&(x.required||x.pinned||pins.has(x.id)))return "empty-required-chunk";
    if(x.tokenizer_sha!==r.identity.tokenizer_sha)return "tokenizer-mismatch";
    return "";
  }
  function closure(keys:Iterable<string>):Set<string>{
    const out=new Set(keys),todo=[...out];
    while(todo.length){for(const d of byId.get(todo.pop()!)!.deps){if(!out.has(d)){out.add(d);todo.push(d);}}}
    return out;
  }
  const mandatory=closure([...chunks.filter(x=>x.required||x.pinned).map(x=>x.id),...pins]);
  const bad:Pair[]=chunks.filter(x=>mandatory.has(x.id)&&why(x)).map(x=>[x.id,why(x)]);
  if(bad.length)return fail("required-chunk-unavailable",bad);
  const cost=(keys:Iterable<string>)=>[...keys].reduce((n,k)=>n+byId.get(k)!.actual_tokens!,0);
  const fits=(total:number,t:number)=>total+r.output_reserve+safetyMargin(t)<=t;
  let chosen=tiers.find(t=>fits(cost(mandatory),t));
  if(chosen===undefined)return fail("required-plus-output-exceeds-resident");
  const selected=new Set(mandatory),reasons=new Map<string,string>();
  const soft=r.explicit_tier??Math.max(chosen,r.mode==="peer"?16384:32768);
  const optional=chunks.filter(x=>!mandatory.has(x.id)).sort((a,b)=>b.priority-a.priority||(a.id<b.id?-1:a.id>b.id?1:0));
  for(const x of optional){
    if(selected.has(x.id))continue;
    const add=[...closure([x.id])].filter(k=>!selected.has(k));
    if(add.some(k=>why(byId.get(k)!))){reasons.set(x.id,why(x)||"dependency-unavailable");continue;}
    const total=cost(selected)+cost(add);
    const level=tiers.find(t=>chosen!<=t&&fits(total,t)&&t<=(x.priority>=800?soft:chosen!));
    if(level===undefined){reasons.set(x.id,"optional-budget");continue;}
    for(const k of add)selected.add(k);chosen=level;
  }
  const ordered=chunks.filter(x=>selected.has(x.id)).map(x=>x.id);
  const omitted:Pair[]=chunks.filter(x=>!selected.has(x.id)).map(x=>[x.id,reasons.get(x.id)??(why(x)||"optional-budget")]);
  const pre=chunks.filter(x=>x.prefix);
  const prefix=hash({segments:pre.map(x=>[x.id,x.content_sha,x.actual_tokens]),serialized_prefix:r.stable_prefix_sha});
  let credit=0;
  if(r.stable_prefix_sha!==null&&c!==null&&equal(c.identity,h.identity)&&c.prefix_sha===prefix
      &&c.observed_at<=now&&now<c.valid_until){
    const n=pre.reduce((sum,x)=>sum+x.actual_tokens!,0);if(c.cached_tokens<=n)credit=c.cached_tokens;
  }
  const total=cost(selected);
  let est:number|null=null;
  if(h.prefill_tps!==null&&h.perf_observed_at!<=now&&now<h.perf_valid_until!)
    est=Math.ceil((total-credit)*1000/h.prefill_tps);
  return freezePlan({status:"READY_FOR_RENDER",reason:"",selected:ordered,omitted,tier:chosen,
    resident_max:h.max_context,counted_input:total,output_reserve:r.output_reserve,safety_margin:safetyMargin(chosen),
    prefix_sha:prefix,cache_credit:credit,prefill_ms_estimate:est,input_fingerprint:key,valid_until:h.valid_until});
}

export function renderGate(value:AllocationInput,plan:Plan,observed:RenderObservation):RenderGateResult {
  planShape(plan);observation(observed);
  const current=allocate(value),r=value.request;
  const fail=(reason:string):RenderGateResult=>({status:"NEEDS_CONTEXT",reason});
  if(current.status!=="READY_FOR_RENDER"||planHash(plan)!==planHash(current))return fail("plan-stale-or-unavailable");
  if(observed.plan_sha!==planHash(plan)||observed.tokenizer_sha!==r.identity.tokenizer_sha
      ||!equal(observed.resident_identity,r.identity)||observed.output_reserve!==r.output_reserve)
    return fail("render-identity-mismatch");
  const chosen=new Set(plan.selected);
  const expected=value.chunks.filter(x=>chosen.has(x.id)).map(x=>[x.id,x.content_sha]);
  if(!equal(observed.rendered_chunks,expected)||observed.serialized_prefix_sha!==r.stable_prefix_sha)
    return fail("rendered-chunks-or-prefix-mismatch");
  if(observed.actual_prompt_tokens+plan.output_reserve+plan.safety_margin>plan.tier)
    return fail("exact-render-over-budget");
  return {status:"READY",plan_sha:planHash(plan),prompt_sha:observed.prompt_sha,
    actual_prompt_tokens:observed.actual_prompt_tokens,output_reserve:plan.output_reserve,
    safety_margin:plan.safety_margin,request_tier:plan.tier,resident_max:plan.resident_max,no_restart:true};
}
