import {test} from "node:test";
import assert from "node:assert/strict";
import {GateRegistry,GateError,selectionHash} from "./gateRecipes.ts";
import type {Recipe,RecipeRef,Binding,GatePlan,GateOutcome,Receipt} from "./gateRecipes.ts";
const H="a".repeat(64),F="b".repeat(64),E="c".repeat(64),D="d".repeat(64);
const FIX=[["tests/gds.frozen.test.mjs",H]] as const;
const SCOPE:Recipe={id:"scope",version:1,operation:"scope-manifest",runner_id:"manifest",runner_sha:H,
  fixtures:[],cases:[{id:"whole-manifest",baseline:"pass"}],timeout_ms:1000,max_output_bytes:1024,seed:null,iterations:null};
const SYNTAX:Recipe={id:"syntax",version:1,operation:"node-syntax",runner_id:"node24",runner_sha:F,
  fixtures:[],cases:[{id:"parse-syntax",baseline:"pass"}],timeout_ms:1000,max_output_bytes:1024,seed:null,iterations:null};
const GDS:Recipe={id:"gds-record-length",version:2,operation:"node-tests",runner_id:"node24",runner_sha:F,
  fixtures:FIX,cases:[{id:"header-known",baseline:"pass"},{id:"truncated-record",baseline:"fail"},
    {id:"malformed-length",baseline:"fail"}],timeout_ms:15000,max_output_bytes:65536,seed:null,iterations:null};
const B:Binding={task_id:"parse-record",generation:H,clone_id:"disposable",base_sha:F,base_manifest_sha:E,
  artifact_sha:F,manifest_sha:E,approval_sha:H,runner_policy_sha:D,recipe_manifest_sha:selectionHash(new GateRegistry([SCOPE,SYNTAX,GDS]).refs())};
const C:Binding={...B,artifact_sha:H,manifest_sha:F,approval_sha:E};
function registry(){return new GateRegistry([SCOPE,SYNTAX,GDS]);}
function raw(p:GatePlan):GateOutcome[]{
  return p.gates.map(g=>({plan_sha:p.plan_sha,recipe_id:g.recipe.id,recipe_sha:g.recipe_sha,
    runner_sha:g.recipe.runner_sha,runner_evidence:D,artifact_sha:p.binding.artifact_sha,
    manifest_sha:p.binding.manifest_sha,fixture_manifest_sha:p.fixture_manifest_sha,
    exit_code:g.expected_exit,elapsed_ms:100,output_bytes:128,output_sha:H,
    cases:g.expected.map(([id,status])=>({id,status,failure_kind:status==="fail"?"assertion":null,iterations:g.recipe.iterations}))}));
}
function baseline(r:GateRegistry){const p=r.compile("baseline",r.refs(),B,FIX,null);return {p,receipt:r.verify(p,raw(p))};}
function candidate(r:GateRegistry){const {receipt}=baseline(r);return r.compile("candidate",r.refs(),C,FIX,receipt);}
test("frozen recipe selection, fail-to-pass and pass-to-pass",()=>{
  const r=registry(),{p,receipt}=baseline(r);
  assert(receipt.accepted);assert.equal(receipt.required_cases,5);
  const g=p.gates.find(x=>x.recipe.id===GDS.id)!;
  assert.equal(g.expected_exit,1);assert.deepEqual(g.expected,[["header-known","pass"],["truncated-record","fail"],["malformed-length","fail"]]);
  const c=r.compile("candidate",r.refs(),C,FIX,receipt);
  assert.equal(c.baseline_receipt_sha,receipt.receipt_sha);
  assert(c.gates.every(x=>x.expected_exit===0&&x.expected.every(y=>y[1]==="pass")));
  const result=r.verify(c,raw(c));assert(result.accepted);assert.equal(result.matched_cases,5);
  assert.equal(result.stage,"candidate");assert.equal(result.artifact_sha,H);
  assert(!JSON.stringify(result).includes("header-known")); // no raw cases on success
});
test("deterministic plan on reordered selection and frozen caller recipe copy",()=>{
  const mutable={...GDS,cases:[...GDS.cases]};const r=new GateRegistry([SCOPE,SYNTAX,mutable]);
  const refs=r.refs();mutable.cases.reverse();
  assert.deepEqual(r.refs(),refs);assert(Object.isFrozen(refs));
  const a=r.compile("baseline",refs,B,FIX,null),b=r.compile("baseline",[...refs].reverse(),B,FIX,null);
  assert.equal(a.plan_sha,b.plan_sha);assert.equal(a,b);assert(Object.isFrozen(a.gates[0].recipe.cases));
});
test("unknown, changed, duplicate, missing scope/test recipes rejected",()=>{
  const r=registry(),refs=r.refs();
  assert.throws(()=>r.compile("baseline",refs.filter(x=>x.id!=="syntax"),B,FIX,null),GateError);
  assert.throws(()=>r.compile("baseline",[{id:"unknown",recipe_sha:H}],B,[],null),GateError);
  assert.throws(()=>r.compile("baseline",refs.map(x=>x.id===GDS.id?{...x,recipe_sha:H}:x),B,FIX,null),GateError);
  assert.throws(()=>r.compile("baseline",[...refs,refs[0]],B,FIX,null),GateError);
  assert.throws(()=>r.compile("baseline",refs.filter(x=>x.id!=="scope"),B,FIX,null),GateError);
  assert.throws(()=>r.compile("baseline",refs.filter(x=>x.id!==GDS.id),B,[],null),GateError);
});
test("fixture exact path/hash no extra or case alias",()=>{
  const r=registry();
  for(const fixtures of [[],[["tests/gds.frozen.test.mjs",F]],[...FIX,["extra",H]],[["../secret",H]],[[...FIX[0]],["TESTS/GDS.FROZEN.TEST.MJS",H]]]){
    assert.throws(()=>r.compile("baseline",r.refs(),B,fixtures as readonly (readonly [string,string])[],null),GateError);
  }
});
test("baseline exact identity, rejected or forged receipt cannot authorize candidate",()=>{
  const r=registry();
  assert.throws(()=>r.compile("baseline",r.refs(),C,FIX,null),GateError);
  assert.throws(()=>r.compile("candidate",r.refs(),C,FIX,null),GateError);
  const p=r.compile("baseline",r.refs(),B,FIX,null),rr=raw(p);
  const i=rr.findIndex(x=>x.recipe_id===GDS.id);
  rr[i]={...rr[i],cases:rr[i].cases.map(c=>({...c,status:"pass",failure_kind:null}))}; // target didn't fail
  const rejected=r.verify(p,rr);assert(!rejected.accepted);
  assert.throws(()=>r.compile("candidate",r.refs(),C,FIX,{...rejected,accepted:true}),GateError);
  assert.throws(()=>r.compile("candidate",r.refs(),C,FIX,rejected),GateError);
});
test("baseline receipt pinned to exact registry/task/base/generation/clone/policy",()=>{
  const r=registry(),{receipt}=baseline(r);
  assert.throws(()=>r.compile("candidate",r.refs(),B,FIX,receipt),GateError);
  for(const changes of [{task_id:"other"},{generation:D},{base_sha:E},{base_manifest_sha:D},{clone_id:"wrong"},{runner_policy_sha:H}]){
    assert.throws(()=>r.compile("candidate",r.refs(),{...C,...changes},FIX,receipt),GateError);
  }
  const other=registry();
  assert.throws(()=>other.compile("candidate",other.refs(),C,FIX,receipt),GateError);
});
test("every expected case required even with zero exit; skip and error fail",()=>{
  for(const status of ["skip","error","timeout"] as const){
    const r=registry(),p=candidate(r),out=raw(p),i=out.findIndex(x=>x.recipe_id===GDS.id);
    out[i]={...out[i],cases:out[i].cases.map((c,j)=>j?c:{...c,status,failure_kind:null})};
    const receipt=r.verify(p,out);assert(!receipt.accepted);assert(receipt.failures.some(x=>x[2]===status));
  }
  const r=registry(),p=candidate(r),out=raw(p),i=out.findIndex(x=>x.recipe_id===GDS.id);
  assert.throws(()=>r.verify(p,out.map((g,j)=>j===i?{...g,cases:[]}:g)),GateError);
  assert.throws(()=>r.verify(p,out.map((g,j)=>j===i?{...g,cases:g.cases.map((c,k)=>k?c:{...c,id:"fake"})}:g)),GateError);
});
test("receipt identity mismatch, missing/duplicate gate, forged plan and replay",()=>{
  const r=registry(),p=candidate(r),out=raw(p);
  for(const change of [{plan_sha:H},{recipe_sha:D},{runner_sha:H},{artifact_sha:F},{manifest_sha:H},{fixture_manifest_sha:D}]){
    assert.throws(()=>r.verify(p,[{...out[0],...change},...out.slice(1)]),GateError);
  }
  assert.throws(()=>r.verify({...p},out),GateError);
  assert.throws(()=>r.verify(p,out.slice(1)),GateError);
  assert.throws(()=>r.verify(p,[out[0],out[0],...out.slice(1)]),GateError);
  assert(r.verify(p,out).accepted);assert.throws(()=>r.verify(p,out),GateError);
});
test("same stage SHA cannot be reissued after verification",()=>{
  const r=registry(),refs=r.refs();
  const first=r.compile("baseline",refs,B,FIX,null),same=r.compile("baseline",refs,B,FIX,null);
  assert.equal(first,same);
  const result=r.verify(first,raw(first));
  assert.throws(()=>r.compile("baseline",refs,B,FIX,null),GateError);
  assert.throws(()=>r.verify(same,raw(same)),GateError);
  const c=r.compile("candidate",refs,C,FIX,result);assert(r.verify(c,raw(c)).accepted);
  assert.throws(()=>r.compile("candidate",refs,C,FIX,result),GateError);
  const distinct=r.compile("candidate",refs,{...C,artifact_sha:D,manifest_sha:H,approval_sha:D},FIX,result);
  assert.notEqual(c.plan_sha,distinct.plan_sha);
});
test("exit and configured time/output bound fail closed",()=>{
  for(const change of [{exit_code:1},{elapsed_ms:1001},{output_bytes:1025}]){
    const r=registry(),p=candidate(r),out=raw(p),i=out.findIndex(x=>x.recipe_id==="scope");
    out[i]={...out[i],...change};
    assert(!r.verify(p,out).accepted);
  }
});
test("strict metadata, no arbitrary commands or unknown operation",()=>{
  for(const bad of [{...GDS,operation:"shell"},{...GDS,argv:["sh","-c","x"]},
    {...GDS,fixtures:[["../bad",H]]},{...GDS,cases:[]},{...GDS,timeout_ms:Infinity},
    {...GDS,max_output_bytes:65537},{...GDS,seed:0},
    {...SCOPE,cases:[{id:"anything",baseline:"pass"}]}]){
    assert.throws(()=>new GateRegistry([bad as Recipe]),GateError);
  }
  const r=registry(),p=candidate(r),out=raw(p);
  assert.throws(()=>r.verify(p,[{...out[0],exit_code:true as unknown as number},...out.slice(1)]),GateError);
  assert.throws(()=>r.verify(p,[{...out[0],cases:[{id:"header-known",status:"fail",failure_kind:null,iterations:null}]},...out.slice(1)]),GateError);
});
test("seeded property is pinned and bounded, not an arbitrary generator script",()=>{
  const property:Recipe={...GDS,id:"seeded",operation:"seeded-property",seed:1234,iterations:32,cases:[{id:"length-invariant",baseline:"pass"}]};
  const r=new GateRegistry([SCOPE,property]);const p=r.compile("baseline",r.refs(),{...B,recipe_manifest_sha:selectionHash(r.refs())},FIX,null);
  assert.equal(p.gates.find(x=>x.recipe.id==="seeded")!.recipe.seed,1234);
  assert.throws(()=>new GateRegistry([SCOPE,{...property,seed:null}]),GateError);
  const out=raw(p),i=out.findIndex(x=>x.recipe_id==="seeded");
  out[i]={...out[i],cases:out[i].cases.map(c=>({...c,iterations:0}))};
  assert(!r.verify(p,out).accepted);
});
test("runtime proxy/accessor/sparse rejection and bounded case counts",()=>{
  assert.throws(()=>new GateRegistry(new Proxy([SCOPE,GDS],{get(){throw Error("getter must not run")}})),GateError);
  assert.throws(()=>new GateRegistry([new Proxy(GDS,{get(){throw Error("proxy must not run")}})]),GateError);
  const getter={...GDS};Object.defineProperty(getter,"id",{get(){throw Error("not read")},enumerable:true});
  assert.throws(()=>new GateRegistry([getter]),GateError);
  assert.throws(()=>new GateRegistry(new Array(2)),GateError);
  const large={...GDS,cases:Array.from({length:256},(_,i)=>({id:"c"+i,baseline:"pass" as const}))};
  const r=new GateRegistry([SCOPE,large]);assert.throws(()=>r.compile("baseline",r.refs(),B,FIX,null),GateError);
});
