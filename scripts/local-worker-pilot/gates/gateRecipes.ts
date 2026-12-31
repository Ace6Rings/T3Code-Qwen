/** Trusted caller-side recipe registry. No runner, shell commands, model or I/O. */
import {createHash} from "node:crypto";
import {types} from "node:util";
type Digest=string;
type Fixture=readonly [string,Digest];
type Stage="baseline"|"candidate";
type Operation="scope-manifest"|"node-syntax"|"node-tests"|"python-unittest"|"seeded-property";
type Expected="pass"|"fail";
type Status=Expected|"skip"|"error"|"timeout";
export interface CaseSpec {readonly id:string;readonly baseline:Expected}
export interface Recipe {
  readonly id:string;readonly version:number;readonly operation:Operation;
  readonly runner_id:string;readonly runner_sha:Digest;
  readonly fixtures:readonly Fixture[];readonly cases:readonly CaseSpec[];
  readonly timeout_ms:number;readonly max_output_bytes:number;
  readonly seed:number|null;readonly iterations:number|null;
}
export interface RecipeRef {readonly id:string;readonly recipe_sha:Digest}
export interface Binding {
  readonly task_id:string;readonly generation:Digest;readonly clone_id:string;
  readonly base_sha:Digest;readonly base_manifest_sha:Digest;
  readonly artifact_sha:Digest;readonly manifest_sha:Digest;
  readonly approval_sha:Digest;readonly runner_policy_sha:Digest;readonly recipe_manifest_sha:Digest;
}
export interface Gate {
  readonly recipe:Recipe;readonly recipe_sha:Digest;readonly expected:readonly (readonly [string,Expected])[];
  readonly expected_exit:number;
}
export interface GatePlan {
  readonly stage:Stage;readonly binding:Binding;readonly refs:readonly RecipeRef[];
  readonly fixture_manifest_sha:Digest;readonly baseline_receipt_sha:Digest|null;
  readonly gates:readonly Gate[];readonly plan_sha:Digest;
}
export interface CaseOutcome {readonly id:string;readonly status:Status;readonly failure_kind:"assertion"|null;readonly iterations:number|null}
export interface GateOutcome {
  readonly plan_sha:Digest;readonly recipe_id:string;readonly recipe_sha:Digest;
  readonly runner_sha:Digest;readonly runner_evidence:Digest;
  readonly artifact_sha:Digest;readonly manifest_sha:Digest;readonly fixture_manifest_sha:Digest;
  readonly exit_code:number|null;readonly elapsed_ms:number;readonly output_bytes:number;readonly output_sha:Digest;
  readonly cases:readonly CaseOutcome[];
}
export interface Receipt {
  readonly stage:Stage;readonly accepted:boolean;readonly plan_sha:Digest;
  readonly task_id:string;readonly generation:Digest;readonly clone_id:string;
  readonly artifact_sha:Digest;readonly manifest_sha:Digest;readonly approval_sha:Digest;
  readonly required_cases:number;readonly matched_cases:number;
  readonly failures:readonly (readonly [string,string,string])[];
  readonly outcome_sha:Digest;readonly receipt_sha:Digest;
}
export class GateError extends Error {readonly code:string;constructor(code:string){super(code);this.code=code;this.name="GateError";}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new GateError(code);}
function obj(x:unknown,keys:readonly string[]):asserts x is Record<string,unknown>{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x));
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const d=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable));
}
function arr(x:unknown,max:number,min=0):asserts x is readonly unknown[]{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&Array.isArray(x)&&x.length>=min&&x.length<=max);
  req(Object.getPrototypeOf(x)===Array.prototype&&Reflect.ownKeys(x).length===x.length+1);
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));req(d&&Object.hasOwn(d,"value"));}
}
function id(x:unknown):asserts x is string{
  req(typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x),"identity");
}
function digest(x:unknown):asserts x is Digest{
  req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity");
}
function int(x:unknown,lo:number,hi:number):asserts x is number{
  req(typeof x==="number"&&Number.isSafeInteger(x)&&x>=lo&&x<=hi,"limit");
}
function path(x:unknown):asserts x is string{
  req(typeof x==="string"&&x.length>0&&x.length<=240,"scope");
  const parts=x.split("/");req(parts.length<=12,"scope");
  for(const s of parts){
    req(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(s)&&!/[\r\n]/.test(s)&&!s.endsWith("."),"scope");
    req(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s.split(".")[0]),"scope");
  }
}
function fixtures(x:unknown):asserts x is readonly Fixture[]{
  arr(x,128);const seen=new Set<string>();
  for(const e of x){arr(e,2,2);path(e[0]);digest(e[1]);const key=e[0].toLowerCase();req(!seen.has(key),"scope");seen.add(key);}
}
function canonical(x:unknown):string{
  if(x===null||typeof x==="string"||typeof x==="boolean"||typeof x==="number")return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;
  return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
function hash(x:unknown):Digest{return createHash("sha256").update(canonical(x),"utf8").digest("hex");}
function same(a:unknown,b:unknown):boolean{return canonical(a)===canonical(b);}
function immutable<T>(x:T):T{
  // Called only after strict metadata validation/construction.
  if(x!==null&&typeof x==="object"){for(const val of Object.values(x))immutable(val);Object.freeze(x);}
  return x;
}
function recipe(x:unknown):asserts x is Recipe{
  obj(x,["id","version","operation","runner_id","runner_sha","fixtures","cases","timeout_ms","max_output_bytes","seed","iterations"]);
  id(x.id);int(x.version,1,1e6);id(x.runner_id);digest(x.runner_sha);
  req(["scope-manifest","node-syntax","node-tests","python-unittest","seeded-property"].includes(x.operation as string),"operation");
  fixtures(x.fixtures);arr(x.cases,256,1);const ids=new Set();
  for(const c of x.cases){obj(c,["id","baseline"]);id(c.id);req(!ids.has(c.id),"cases");ids.add(c.id);req(c.baseline==="pass"||c.baseline==="fail","cases");}
  int(x.timeout_ms,1,120000);int(x.max_output_bytes,1,65536);
  if(x.operation==="seeded-property"){int(x.seed,0,0xffffffff);int(x.iterations,1,10000);}
  else req(x.seed===null&&x.iterations===null,"operation");
  if(x.operation==="scope-manifest"||x.operation==="node-syntax"){
    const cases=x.cases as readonly CaseSpec[];
    req(cases.length===1&&cases[0].baseline==="pass"&&x.fixtures.length===0,"operation");
    if(x.operation==="scope-manifest")req(cases[0].id==="whole-manifest","scope");
  }else req(x.fixtures.length>0,"fixtures");
}
function ref(x:unknown):asserts x is RecipeRef{obj(x,["id","recipe_sha"]);id(x.id);digest(x.recipe_sha);}
export function selectionHash(selected:readonly RecipeRef[]):Digest{
  arr(selected,16,1);for(const r of selected)ref(r);
  req(new Set(selected.map(r=>r.id)).size===selected.length,"duplicate");
  return hash([...selected].sort((a,z)=>a.id<z.id?-1:a.id>z.id?1:0));
}
function binding(x:unknown):asserts x is Binding{
  obj(x,["task_id","generation","clone_id","base_sha","base_manifest_sha","artifact_sha","manifest_sha","approval_sha","runner_policy_sha","recipe_manifest_sha"]);
  id(x.task_id);id(x.clone_id);
  for(const k of ["generation","base_sha","base_manifest_sha","artifact_sha","manifest_sha","approval_sha","runner_policy_sha","recipe_manifest_sha"])digest(x[k]);
}
function outcome(x:unknown):asserts x is GateOutcome{
  obj(x,["plan_sha","recipe_id","recipe_sha","runner_sha","runner_evidence","artifact_sha","manifest_sha","fixture_manifest_sha",
    "exit_code","elapsed_ms","output_bytes","output_sha","cases"]);
  id(x.recipe_id);
  for(const k of ["plan_sha","recipe_sha","runner_sha","runner_evidence","artifact_sha","manifest_sha","fixture_manifest_sha","output_sha"])digest(x[k]);
  if(x.exit_code!==null)int(x.exit_code,-255,255);int(x.elapsed_ms,0,120000);int(x.output_bytes,0,65536);
  arr(x.cases,256);const seen=new Set();
  for(const c of x.cases){
    obj(c,["id","status","failure_kind","iterations"]);id(c.id);req(!seen.has(c.id),"cases");seen.add(c.id);
    req(["pass","fail","skip","error","timeout"].includes(c.status as string),"cases");
    req(c.status==="fail"?c.failure_kind==="assertion":c.failure_kind===null,"cases");
    if(c.iterations!==null)int(c.iterations,0,10000);
  }
}
export class GateRegistry {
  readonly #recipes:Map<string,Recipe>;
  readonly #plans=new WeakSet<GatePlan>();
  readonly #issued=new Map<Digest,GatePlan>();
  readonly #verified=new WeakSet<GatePlan>();
  readonly #receipts=new WeakMap<Receipt,GatePlan>();
  constructor(recipes:readonly Recipe[]){
    arr(recipes,64,1);this.#recipes=new Map();
    for(const r of recipes){recipe(r);req(!this.#recipes.has(r.id),"duplicate");
      // detached data snapshot; never hold mutable caller recipe objects
      const copy=JSON.parse(canonical(r)) as Recipe;this.#recipes.set(copy.id,immutable(copy));}
  }
  refs():readonly RecipeRef[]{
    return immutable([...this.#recipes.values()].map(r=>({id:r.id,recipe_sha:hash(r)})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));
  }
  compile(stage:Stage,selected:readonly RecipeRef[],b:Binding,observedFixtures:readonly Fixture[],baseline:Receipt|null):GatePlan{
    req(stage==="baseline"||stage==="candidate","stage");arr(selected,16,1);binding(b);fixtures(observedFixtures);
    const seen=new Set<string>(),expectedFixtures=new Map<string,string>(),gates:Gate[]=[];
    let scopes=0,suites=0,cases=0;
    const ordered=[...selected];
    for(const r of ordered)ref(r);
    ordered.sort((a,z)=>a.id<z.id?-1:a.id>z.id?1:0);
    for(const r of ordered){
      req(!seen.has(r.id),"duplicate");seen.add(r.id);
      const known=this.#recipes.get(r.id);
      req(known&&hash(known)===r.recipe_sha,"unknown-or-stale-recipe");
      if(known.operation==="scope-manifest")scopes++;
      if(known.fixtures.length)suites++;
      for(const [p,h] of known.fixtures){
        req(!expectedFixtures.has(p)||expectedFixtures.get(p)===h,"fixtures");expectedFixtures.set(p,h);
      }
      const expected=known.cases.map(c=>[c.id,stage==="baseline"?c.baseline:"pass"] as const);
      cases+=expected.length;req(cases<=256,"limit");
      gates.push({recipe:known,recipe_sha:r.recipe_sha,expected,expected_exit:expected.some(c=>c[1]==="fail")?1:0});
    }
    req(scopes===1&&suites>0,"required-gates");
    const canonicalFixtures=[...expectedFixtures.entries()].sort((a,z)=>a[0]<z[0]?-1:a[0]>z[0]?1:0);
    fixtures(canonicalFixtures);
    const actual=[...observedFixtures].sort((a,z)=>a[0]<z[0]?-1:a[0]>z[0]?1:0);
    req(same(canonicalFixtures,actual),"fixtures");
    const refs=ordered.map(r=>({...r}));
    req(selectionHash(refs)===b.recipe_manifest_sha,"recipe-manifest");
    let baseline_sha:Digest|null=null;
    if(stage==="baseline"){
      req(baseline===null&&b.artifact_sha===b.base_sha&&b.manifest_sha===b.base_manifest_sha,"baseline");
    }else{
      req(b.artifact_sha!==b.base_sha&&b.manifest_sha!==b.base_manifest_sha,"no-op");
      req(baseline!==null&&typeof baseline==="object"&&!types.isProxy(baseline),"baseline");
      const prior=this.#receipts.get(baseline);
      req(prior&&baseline.accepted&&prior.stage==="baseline","baseline");
      req(same(prior.refs,refs)&&prior.fixture_manifest_sha===hash(actual),"baseline");
      for(const k of ["task_id","generation","clone_id","base_sha","base_manifest_sha","runner_policy_sha","recipe_manifest_sha"] as const)
        req(prior.binding[k]===b[k],"baseline");
      baseline_sha=baseline.receipt_sha;
    }
    const partial={stage,binding:{...b},refs,fixture_manifest_sha:hash(actual),baseline_receipt_sha:baseline_sha,gates};
    const plan_sha=hash(partial);
    const existing=this.#issued.get(plan_sha);
    if(existing){req(!this.#verified.has(existing),"duplicate-receipt");return existing;}
    // Never evict a verified plan and reopen replay. New registry lifetime
    // requires a distinct trusted controller generation/durable ledger.
    req(this.#issued.size<128,"registry-lifetime");
    const p=immutable({...partial,plan_sha}) as GatePlan;
    this.#issued.set(plan_sha,p);this.#plans.add(p);return p;
  }
  verify(plan:GatePlan,results:readonly GateOutcome[]):Receipt{
    // Only this instance's compiled frozen plan objects accepted; durable
    // trusted caller must recompile/reverify actual persisted evidence after crash.
    req(typeof plan==="object"&&plan!==null&&!types.isProxy(plan)&&this.#plans.has(plan),"plan");
    req(!this.#verified.has(plan),"duplicate-receipt");
    arr(results,16,1);const byId=new Map<string,GateOutcome>();
    for(const r of results){outcome(r);req(!byId.has(r.recipe_id),"duplicate");byId.set(r.recipe_id,r);}
    req(byId.size===plan.gates.length&&plan.gates.every(g=>byId.has(g.recipe.id)),"missing-gate");
    let total=0,matched=0;const failures:Array<readonly [string,string,string]>=[];const ordered:GateOutcome[]=[];
    for(const g of plan.gates){
      const r=byId.get(g.recipe.id)!;ordered.push(r);
      req(r.plan_sha===plan.plan_sha&&r.recipe_sha===g.recipe_sha&&r.runner_sha===g.recipe.runner_sha
        &&r.artifact_sha===plan.binding.artifact_sha&&r.manifest_sha===plan.binding.manifest_sha
        &&r.fixture_manifest_sha===plan.fixture_manifest_sha,"receipt-identity");
      if(r.elapsed_ms>g.recipe.timeout_ms||r.output_bytes>g.recipe.max_output_bytes)failures.push([g.recipe.id,"gate","limit"]);
      if(r.exit_code!==g.expected_exit)failures.push([g.recipe.id,"gate","exit"]);
      const cases=new Map(r.cases.map(c=>[c.id,c]));
      req(cases.size===g.expected.length&&g.expected.every(([id])=>cases.has(id)),"missing-or-unknown-case");
      for(const [id,expected] of g.expected){
        total++;const actual=cases.get(id)!;
        if(actual.iterations!==g.recipe.iterations)failures.push([g.recipe.id,id,"iteration-count"]);
        else if(actual.status===expected)matched++;
        else failures.push([g.recipe.id,id,actual.status]);
      }
    }
    const partial={stage:plan.stage,accepted:failures.length===0&&matched===total&&total>0,plan_sha:plan.plan_sha,
      task_id:plan.binding.task_id,generation:plan.binding.generation,clone_id:plan.binding.clone_id,
      artifact_sha:plan.binding.artifact_sha,manifest_sha:plan.binding.manifest_sha,approval_sha:plan.binding.approval_sha,
      required_cases:total,matched_cases:matched,failures,outcome_sha:hash(ordered)};
    const receipt=immutable({...partial,receipt_sha:hash(partial)}) as Receipt;
    this.#verified.add(plan);this.#receipts.set(receipt,plan);return receipt;
  }
}
