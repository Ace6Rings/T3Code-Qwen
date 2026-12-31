import {test} from "node:test";import assert from "node:assert/strict";
import {LeafBudget,BudgetError} from "./leafBudget.ts";
import type {Contract,Lease,Completion,Verification} from "./leafBudget.ts";
const H="a".repeat(64),A="b".repeat(64),B="c".repeat(64);
const base:Contract={id:"leaf",generation:H,classification:"reasoning-required",selection:"auto",startedMs:0,
 limits:{maxCalls:4,maxOutput:3500,maxWallMs:150_000,perCallOutput:1536,repairCalls:1,repairOutput:500,repairWallMs:30_000,directParentTokens:2000}};
const setup=(over:Partial<Contract>={})=>new LeafBudget({...base,...over});
const complete=(b:LeafBudget,l:Lease,out:number,result:Completion["result"]="complete",t=1000,artifactSha=A)=>{
 b.complete({lease:l,completedMs:t,usage:{kind:"actual",outputTokens:out},result,artifacts:result==="complete"?1:0,
 ...(result==="complete"?{artifactSha}:{})},t)
};
const verify=(b:LeafBudget,status:Verification["status"]="accepted",t=2000,artifactSha=A,cost=300)=>
 b.verify({artifactSha,status,evidenceSha:H,expectedRepairParentTokens:cost},t);
test("native effort auto classification, explicit manual unchanged",()=>{
 assert.equal(setup().issue(0)!.effort,"low");assert.equal(setup({classification:"mechanical"}).issue(0)!.effort,"off");
 for(const selection of ["off","low","medium","high","xhigh"] as const)assert.equal(setup({classification:"mechanical",selection}).issue(0)!.effort,selection)
});
test("aggregate cap stops continuation even when individual calls within cap",()=>{
 const b=setup();let l=b.issue(0)!;complete(b,l,1536,"partial");l=b.issue(1001)!;assert.equal(l.maxCompletionTokens,1464);
 complete(b,l,1464,"partial",2000);assert.equal(b.summary().state,"ESCALATE");assert.equal(b.summary().actualOutputTokens,3000);
 assert.throws(()=>b.issue(2001),BudgetError)
});
test("native-style partial then continuation complete aggregate 2897",()=>{
 const b=setup();let l=b.issue(0)!;complete(b,l,1025,"partial");l=b.issue(1001)!;complete(b,l,496,"partial",2000);
 l=b.issue(2001)!;assert.equal(l.maxCompletionTokens,1479);complete(b,l,1376,"complete",3000);
 assert.equal(b.summary().state,"AWAIT_VERIFY");assert.equal(b.summary().actualOutputTokens,2897);assert.equal(b.summary().acceptedArtifactSha,null);
 verify(b,"accepted",3100);assert.equal(b.summary().acceptedArtifactSha,A)
});
test("one reserved repair, exact verifier hash and manual high unchanged",()=>{
 const b=setup({selection:"high"});complete(b,b.issue(0)!,1000);assert.throws(()=>verify(b,"accepted",2000,B));
 verify(b,"repairable");const l=b.issue(2000)!;assert.equal(l.maxCompletionTokens,500);assert.equal(l.effort,"high");
 complete(b,l,300,"complete",2200,B);verify(b,"repairable",2300,B);assert.equal(b.summary().state,"ESCALATE");assert.equal(b.summary().completedArtifacts,2);
 assert.throws(()=>b.issue(2301),BudgetError)
});
test("auto mechanical repair uses low only after verifier repairable",()=>{
 const b=setup({classification:"mechanical"});complete(b,b.issue(0)!,200);verify(b,"repairable");assert.equal(b.issue(2000)!.effort,"low")
});
test("parent cost estimate equal direct baseline blocks repair",()=>{
 const b=setup();b.recordParentTokens(1700,0);complete(b,b.issue(0)!,100);verify(b,"repairable",2000,A,300);
 assert.equal(b.summary().reason,"parent-cost")
});
test("elapsed and actual parent cost stop active; late drain never revives",()=>{
 const b=setup(),l=b.issue(0)!;b.recordParentTokens(2000,500);assert.equal(b.summary().needsDrain,true);
 complete(b,l,120,"complete",600);assert.equal(b.summary().state,"ESCALATE");assert.equal(b.summary().acceptedArtifactSha,null);
 assert.equal(b.summary().needsDrain,false);assert.throws(()=>complete(b,l,120,"complete",601),BudgetError)
});
test("stopped before late receipt observed; authentic earlier completion can drain",()=>{
 const b=setup(),l=b.issue(0)!;b.stop(300);b.complete({lease:l,completedMs:200,usage:{kind:"actual",outputTokens:60},result:"complete",artifacts:1,artifactSha:A},350);
 assert.equal(b.summary().state,"STOPPED");assert.equal(b.summary().actualOutputTokens,60);assert.equal(b.summary().acceptedArtifactSha,null)
});
test("unknown not silently zero, no continuation",()=>{
 const b=setup(),l=b.issue(0)!;assert.equal(b.summary().outputCoverage,"pending");b.complete({lease:l,completedMs:100,usage:{kind:"unknown"},result:"partial",artifacts:0},100);
 assert.equal(b.summary().unknownUsageCalls,1);assert.equal(b.summary().outputCoverage,"partial");assert.equal(b.summary().state,"ESCALATE");
 assert.throws(()=>b.issue(100),BudgetError)
});
test("duplicate and cross-ledger identity invalid",()=>{
 const b=setup(),a=setup(),l=b.issue(0)!;a.issue(0);assert.throws(()=>complete(a,l,100));assert.throws(()=>complete(b,{...l},100));
 complete(b,l,100);assert.throws(()=>complete(b,l,100));verify(b)
});
test("over-cap actual count retained, cannot accept",()=>{
 const b=setup();complete(b,b.issue(0)!,1537);assert.equal(b.summary().reason,"receipt-over-budget");assert.equal(b.summary().actualOutputTokens,1537);
 assert.throws(()=>verify(b))
});
test("wall reserved; tick leaves active until drained, late completion denied",()=>{
 const b=setup(),l=b.issue(0)!;assert.equal(l.deadlineMs,120000);b.tick(120000);assert.equal(b.summary().reason,"wall");assert.equal(b.summary().needsDrain,true);
 complete(b,l,30,"complete",120001);assert.equal(b.summary().state,"ESCALATE")
});
test("malformed and partial artifacts rejected; fatal verifier stops",()=>{
 const b=setup(),l=b.issue(0)!;assert.throws(()=>b.complete({lease:l,completedMs:100,usage:{kind:"actual",outputTokens:20},result:"partial",artifacts:1,artifactSha:A},100));
 complete(b,l,20,"malformed");assert.equal(b.summary().reason,"malformed");
 const c=setup();complete(c,c.issue(0)!,30);verify(c,"fatal");assert.equal(c.summary().reason,"verification")
});
test("invalid limits, time, usage and explicit selection",()=>{
 for(const v of [{repairCalls:2},{repairOutput:3500},{repairWallMs:150000},{maxCalls:NaN},{perCallOutput:4000},{repairCalls:0}])assert.throws(()=>setup({limits:{...base.limits,...v}}));
 const b=setup(),l=b.issue(10)!;assert.throws(()=>complete(b,l,10,"complete",9));assert.throws(()=>complete(b,l,NaN));
 assert.equal(b.summary().state,"ACTIVE")
});
test("runtime contract replacement rejected, unknown metadata not retained",()=>{
 const b=setup({...base,private:"secret",limits:{...base.limits,private:{secret:"not retained"}}} as Contract);
 assert.throws(()=>{(b as any).contract={...base,selection:"off"}});
 assert.throws(()=>{(b.contract.limits as any).maxOutput=999999});
 assert.equal("private" in b.contract,false);assert.equal("private" in b.contract.limits,false);
 assert.equal(b.issue(0)!.effort,"low")
});
