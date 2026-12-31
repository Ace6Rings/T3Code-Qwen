import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { allocate, renderGate, planHash, PolicyError, TIERS } from "./contextPolicy.ts";
import type { Identity, Resident, Request, Chunk, Kind, AllocationInput, Plan, RenderObservation, Cache } from "./contextPolicy.ts";

const H="a".repeat(64),F="b".repeat(64),E="c".repeat(64);
const I:Identity={tenant:"tenant",project:"gds",host:"rx6600",model_sha:H,runtime_sha:F,template_sha:E,tokenizer_sha:H,session:"session"};
const HOST:Resident={identity:I,max_context:65536,max_output:8192,consent_evidence:E,capacity_evidence:H,
  observed_at:1,valid_until:1000,local:true,prefill_tps:1000,perf_observed_at:1,perf_valid_until:100};
const REQ:Request={mode:"peer",identity:I,output_reserve:1024,pins:[],explicit_tier:null,stable_prefix_sha:null,current_turn_id:null};
function ch(id:string,kind:Kind,actual:number|null=100,kw:Partial<Chunk>={}):Chunk{
  return {id,kind,content_sha:createHash("sha256").update(id).digest("hex"),tenant:I.tenant,project:I.project,
    trust:["system","tools","contract","user"].includes(kind)?"instruction":"data",allowed:true,
    required:["system","tools","contract"].includes(kind),pinned:false,prefix:kind==="system",
    deps:[],priority:500,actual_tokens:actual,tokenizer_sha:actual===null?null:H,
    count_evidence:actual===null?null:E,estimated_tokens:null,...kw};
}
const BASE=[ch("sys","system",512),ch("tool","tools",256),ch("task","contract",600)];
function inp(chunks:readonly Chunk[]=BASE,request:Request=REQ,resident:Resident=HOST,now=2,cache:Cache|null=null):AllocationInput{
  return {request,resident,chunks,now,cache};
}
function plan(chunks:readonly Chunk[]=BASE,request:Request=REQ,resident:Resident=HOST,now=2,cache:Cache|null=null){
  return allocate(inp(chunks,request,resident,now,cache));
}
function ob(x:Plan,v:AllocationInput,count:number,kw:Partial<RenderObservation>={}):RenderObservation{
  return {plan_sha:planHash(x),prompt_sha:E,tokenizer_sha:H,resident_identity:I,
    actual_prompt_tokens:count,rendered_chunks:v.chunks.filter(c=>x.selected.includes(c.id)).map(c=>[c.id,c.content_sha]),
    serialized_prefix_sha:v.request.stable_prefix_sha,output_reserve:v.request.output_reserve,evidence:F,...kw};
}
function gate(x:Plan,v:AllocationInput=inp(),count=1500,kw:Partial<RenderObservation>={}){
  return renderGate(v,x,ob(x,v,count,kw));
}
const reason=(x:{status:string;reason?:string})=>x.reason;
test("minimum peer envelope, exact rendered count, no restart",()=>{
  const x=plan();assert.equal(x.status,"READY_FOR_RENDER");assert.equal(x.tier,8192);
  assert.equal(x.resident_max,65536);assert.equal(x.counted_input,1368);
  const result=gate(x);assert.equal(result.status,"READY");if(result.status==="READY")assert.equal(result.no_restart,true);
  assert.equal(reason(gate(x,inp(),8192)),"exact-render-over-budget");
});
test("required over capacity never silently truncates",()=>{
  const x=plan([...BASE,ch("large","file",65000,{required:true})]);
  assert.equal(x.reason,"required-plus-output-exceeds-resident");assert.deepEqual(x.selected,[]);
});
test("missing, denied, cross-tenant or estimated-only pins",()=>{
  assert.equal(plan(BASE,{...REQ,pins:["missing"]}).reason,"missing-user-pin");
  for(const pin of [ch("pin","file",200,{allowed:false,pinned:true}),ch("pin","file",200,{tenant:"other"}),
    ch("pin","history",null,{estimated_tokens:20})]){
    assert.equal(plan([...BASE,pin],{...REQ,pins:["pin"]}).reason,"required-chunk-unavailable");
  }
});
test("optional estimate excluded",()=>{
  const x=plan([...BASE,ch("unknown","file",null,{estimated_tokens:10})]);
  assert(!x.selected.includes("unknown"));assert.deepEqual(x.omitted,[["unknown","estimated-only"]]);
});
test("wrong tokenizer fingerprint",()=>{
  const c=ch("f","file",20,{tokenizer_sha:F});
  assert.equal(plan([...BASE,{...c,required:true}]).reason,"required-chunk-unavailable");
  assert.deepEqual(plan([...BASE,c]).omitted,[["f","tokenizer-mismatch"]]);
});
test("high priority complete dependency closure, peer soft limit",()=>{
  const x=plan([...BASE,ch("map","map",5000,{priority:10}),ch("slice","file",6000,{priority:900,deps:["map"]}),
    ch("old","history",9000,{priority:100})]);
  assert.equal(x.tier,16384);assert(x.selected.includes("map"));assert(x.selected.includes("slice"));assert(!x.selected.includes("old"));
});
test("no orphan dependency, required denied",()=>{
  const a=ch("map","map",20,{allowed:false}),b=ch("slice","file",20,{deps:["map"],priority:900});
  const x=plan([...BASE,a,b]);assert(!x.selected.includes("slice"));assert(x.omitted.some(y=>y[0]==="slice"&&y[1]==="dependency-unavailable"));
  assert.equal(plan([...BASE,a,{...b,required:true}]).reason,"required-chunk-unavailable");
});
test("daily optional 32K, mandatory 64K",()=>{
  const c=ch("history","history",22000,{priority:900});
  assert.equal(plan([...BASE,c,ch("turn","user",20,{required:true})],{...REQ,mode:"daily",current_turn_id:"turn"}).tier,32768);
  assert.equal(plan([...BASE,{...c,actual_tokens:40000,pinned:true}]).tier,65536);
});
test("explicit tier unavailable no reload",()=>{
  assert.equal(plan(BASE,{...REQ,explicit_tier:131072}).reason,"explicit-tier-unavailable");
  const x=plan(BASE,{...REQ,explicit_tier:32768});assert.equal(x.tier,32768);assert.equal(x.counted_input,1368);
});
test("stale capacity, wrong identity, output reserve fail",()=>{
  assert.equal(plan(BASE,REQ,HOST,1000).reason,"stale-capacity");
  assert.equal(plan(BASE,REQ,{...HOST,identity:{...I,model_sha:F}}).reason,"resident-identity-mismatch");
  assert.equal(plan(BASE,{...REQ,output_reserve:8192},{...HOST,max_output:512}).reason,"output-reserve-unavailable");
});
test("stale cache/rate advisory never invalidates same plan",()=>{
  const r={...REQ,stable_prefix_sha:H},initial=plan(BASE,r);
  const c:Cache={identity:I,prefix_sha:initial.prefix_sha,cached_tokens:512,observed_at:1,valid_until:100};
  const x=plan(BASE,r,HOST,2,c),stale=plan(BASE,r,HOST,101,c);
  assert.equal(x.cache_credit,512);assert.equal(x.counted_input,1368);
  assert.equal(stale.cache_credit,0);assert.equal(stale.prefill_ms_estimate,null);
  assert.equal(planHash(x),planHash(stale));
  assert.equal(gate(x,inp(BASE,r,HOST,101,c),1400).status,"READY");
});
test("cache namespace strict, no context credit",()=>{
  const r={...REQ,stable_prefix_sha:H},base=plan(BASE,r);
  const c:Cache={identity:I,prefix_sha:base.prefix_sha,cached_tokens:512,observed_at:1,valid_until:100};
  for(const i of [{...I,tenant:"other"},{...I,project:"other"},{...I,host:"other"},
    {...I,session:"other"},{...I,template_sha:H},{...I,model_sha:F},{...I,runtime_sha:H},{...I,tokenizer_sha:F}]){
    assert.equal(plan(BASE,r,HOST,2,{...c,identity:i}).cache_credit,0);
  }
  assert.equal(plan(BASE,r,HOST,2,{...c,cached_tokens:513}).cache_credit,0);
  assert.equal(plan(BASE,REQ,HOST,2,{...c,prefix_sha:plan().prefix_sha}).cache_credit,0);
  const x=plan(BASE,r,HOST,2,c);assert.equal(reason(gate(x,inp(BASE,r,HOST,2,c),8192)),"exact-render-over-budget");
});
test("forged plan, tokenizer, output reserve",()=>{
  const x=plan();
  assert.equal(reason(gate({...x,tier:65536},inp(),1000)),"plan-stale-or-unavailable");
  assert.equal(reason(gate(x,inp(),1000,{tokenizer_sha:F})),"render-identity-mismatch");
  assert.equal(reason(gate(x,inp(),1000,{output_reserve:2048})),"render-identity-mismatch");
});
test("latest daily user and explicit peer steering mandatory",()=>{
  const r:Request={...REQ,mode:"daily",current_turn_id:"turn"};
  assert.equal(plan(BASE,r).reason,"missing-required-current-turn");
  const c=ch("turn","user",100,{required:true});
  for(const bad of [{...c,required:false},{...c,trust:"data" as const}]){
    assert.equal(plan([...BASE,bad],r).reason,"missing-required-current-turn");
  }
  assert(plan([...BASE,c],r).selected.includes("turn"));
  assert.equal(plan([...BASE,{...c,actual_tokens:65000}],r).reason,"required-plus-output-exceeds-resident");
  assert.equal(plan(BASE,{...REQ,current_turn_id:"turn"}).reason,"missing-required-current-turn");
});
test("final render dropped pin, changed content, reverse order, prefix, zero count",()=>{
  const c=ch("pin","file",50,{pinned:true}),chunks=[...BASE,c],r={...REQ,stable_prefix_sha:H},v=inp(chunks,r),x=allocate(v);
  const pairs=chunks.map(y=>[y.id,y.content_sha] as const);
  assert.equal(reason(gate(x,v,1500,{rendered_chunks:pairs.slice(0,3)})),"rendered-chunks-or-prefix-mismatch");
  assert.equal(reason(gate(x,v,1500,{rendered_chunks:[...pairs].reverse()})),"rendered-chunks-or-prefix-mismatch");
  assert.equal(reason(gate(x,v,1500,{rendered_chunks:[...pairs.slice(0,3),["pin",H]]})),"rendered-chunks-or-prefix-mismatch");
  assert.equal(reason(gate(x,v,1500,{serialized_prefix_sha:F})),"rendered-chunks-or-prefix-mismatch");
  assert.equal(gate(x,v,1500).status,"READY");
  assert.equal(plan([...BASE,{...c,actual_tokens:0}]).reason,"required-chunk-unavailable");
  assert.throws(()=>gate(x,v,0),PolicyError);
});
test("invalid numeric and trust wire values",()=>{
  for(const v of [NaN,Infinity,true,-1])assert.throws(()=>plan([...BASE,ch("bad","file",v as number)]),PolicyError);
  assert.throws(()=>plan(BASE,REQ,{...HOST,max_context:true as unknown as number}),PolicyError);
  assert.throws(()=>plan([...BASE,ch("bad","file",50,{trust:"instruction"})]),PolicyError);
  assert.throws(()=>plan([...BASE,ch("bad","contract",50,{required:false})]),PolicyError);
});
test("prefix order, dependency order, missing system/contract",()=>{
  assert.throws(()=>plan([...BASE,ch("prefix","contract",50,{prefix:true})]),PolicyError);
  assert.throws(()=>plan([...BASE,ch("late","file",50,{deps:["missing"]})]),PolicyError);
  assert.equal(plan([ch("other","history")],{...REQ,mode:"daily"}).reason,"missing-system");
  assert.equal(plan([BASE[0]]).reason,"missing-task-contract");
});
test("deterministic tie order and bounded chunks",()=>{
  assert.equal(planHash(plan()),planHash(plan()));
  assert.throws(()=>plan([...BASE,...Array.from({length:256},(_,i)=>ch("x"+i,"history"))]),PolicyError);
});
test("exact reviewed Python fixture digest parity",()=>{
  assert.equal(planHash(plan()),"c0779026dd2f780a08da3bbaa9b5ebe8cd9ddaefee2c570bd3a793918e8fa68a");
  assert.equal(planHash(plan([...BASE,ch("map","map",5000,{priority:10}),ch("slice","file",6000,{priority:900,deps:["map"]})])),
    "807f5b467dac43f713975b3839f2176fb292f5352a563f0529699938b4c98380");
  assert.equal(planHash(plan([...BASE,ch("pin","file",100,{pinned:true})],{...REQ,pins:["pin"]})),
    "bcb9ffc94db44b553ddc0a6a6c59400654b60a7a611e98e0309aef6b5c570db7");
});
test("strict runtime schema rejects extra fields, sparse arrays, accessors, newline IDs",()=>{
  assert.throws(()=>allocate({...inp(),unknown:1} as AllocationInput),PolicyError);
  assert.throws(()=>plan([...BASE,ch("bad\n","file")]),PolicyError);
  const sparse=new Array<Chunk>(4);sparse[0]=BASE[0];assert.throws(()=>plan(sparse),PolicyError);
  const getter={...BASE[0]};Object.defineProperty(getter,"id",{get(){throw Error("must not read accessor");},enumerable:true});
  assert.throws(()=>plan([getter,...BASE.slice(1)]),PolicyError);
  assert.throws(()=>plan(BASE,{...REQ,explicit_tier:true as unknown as number}),PolicyError);
  assert.throws(()=>allocate(new Proxy(inp(),{get(){throw Error("must not access proxy");}})),PolicyError);
  assert.throws(()=>plan(new Proxy(BASE,{get(){throw Error("must not access array proxy");}})),PolicyError);
  const revocable=Proxy.revocable({...BASE[0]},{});revocable.revoke();
  assert.throws(()=>plan([revocable.proxy,...BASE.slice(1)]),PolicyError);
  assert(Object.isFrozen(TIERS));assert.throws(()=>(TIERS as unknown as number[]).reverse(),TypeError);
  assert.deepEqual(TIERS,[8192,16384,32768,65536,131072]);
});
