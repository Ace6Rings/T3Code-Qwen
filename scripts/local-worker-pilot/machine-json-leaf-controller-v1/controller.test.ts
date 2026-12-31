import test from "node:test";
import assert from "node:assert/strict";
import {MachineLeafController,type Binding,type TrustedAdapter} from "./controller.ts";
const base:Binding={assignmentId:"a",sessionId:"s",turnId:"t",messageId:"m",attemptId:"x",
  engineGeneration:"g",backendRequestId:"r"};
const B=(s:string)=>Buffer.from(s);
const delta=(seq:number,text:string,b=base)=>({kind:"visible_delta",binding:b,seq,chunk:B(text)});
const terminal=(seq:number,finish="stop",b=base)=>({kind:"terminal",binding:b,seq,finish});
const drain=(b=base)=>({binding:b,evidence_sha:"a".repeat(64),physical_released:true});
function create(opts:Partial<TrustedAdapter>={}){
  const calls={events:0,stop:0,drain:0};
  const c=new MachineLeafController({optIn:true,lane:"raw-machine-json",binding:base},{
    verifyEvent:()=>{calls.events++;return true;},
    mayRequestStop:()=>{calls.stop++;return true;},
    verifyPhysicalDrain:()=>{calls.drain++;return true;},...opts});
  return {c,calls};
}
function duplicate(c:MachineLeafController){
  c.observe(delta(0,'{"end":1,'));
  return c.observe(delta(1,'"end"'));
}
test("duplicate stops local parent attempts before any length terminal",()=>{
  const {c,calls}=create();const out=duplicate(c);
  assert.equal(out.state,"REJECTED");assert.equal(out.reason,"duplicate_key");
  assert.equal(c.parentSubmissionGate(),"BLOCK");assert.equal(c.parentSubmissionGate(),"BLOCK");
  assert.equal(calls.stop,0);assert.equal(c.snapshot().drainObserved,false);
  const i=c.takeStopIntent();assert.equal(i?.binding.backendRequestId,"r");
  assert.equal(i?.seq,1);assert.equal(calls.stop,1);assert.equal(c.takeStopIntent(),null);
  assert.equal(c.snapshot().drainObserved,false);
});
test("no STOP without independent authority, one consideration",()=>{
  let n=0; const {c}=create({mayRequestStop:()=>{n++;return false;}});
  duplicate(c);assert.equal(c.takeStopIntent(),null);assert.equal(c.takeStopIntent(),null);assert.equal(n,1);
});
test("revoked/throwing stop predicate",()=>{
  const {c}=create({mayRequestStop:()=>{throw Error("private");}});
  duplicate(c);assert.equal(c.takeStopIntent(),null);
  assert.equal(JSON.stringify(c.snapshot()).includes("private"),false);
});
test("gaps and replays reject without stop",()=>{
  for(const events of [[delta(1,"{}")],[delta(0,"{"),delta(0,"{")]]){
    const {c}=create();for(const e of events)c.observe(e);
    assert.equal(c.snapshot().state,"REJECTED");assert.equal(c.takeStopIntent(),null);
  }
});
test("wrong attempt/session/message/turn/engine/request/assignment",()=>{
  for(const k of Object.keys(base) as (keyof Binding)[]){
    const {c,calls}=create();c.observe(delta(0,"{}",{...base,[k]:"stale"}));
    assert.equal(c.snapshot().state,"REJECTED");assert.equal(calls.events,0);assert.equal(c.takeStopIntent(),null);
  }
});
test("unverified event cannot trigger stop",()=>{
  const {c}=create({verifyEvent:()=>false});c.observe(delta(0,'{"end":1,"end"'));
  assert.equal(c.snapshot().reason,"event_unverified");assert.equal(c.takeStopIntent(),null);
});
test("ordinary non-opted chat bypass does not inspect content or adapter",()=>{
  const bad=new Proxy({}, {get(){throw Error("must not inspect");}});
  const c=new MachineLeafController({optIn:false},bad as TrustedAdapter);
  assert.equal(c.observe(bad).state,"BYPASS");assert.equal(c.parentSubmissionGate(),"EXISTING_POLICY");
  assert.equal(c.takeStopIntent(),null);assert.equal(c.observeDrain(bad),false);
});
test("valid syntax alone is not promotion and requires independent drain",()=>{
  const {c}=create();assert.equal(c.observe(delta(0,"{}")).state,"RECEIVING");
  const r=c.observe(terminal(1));assert.equal(r.state,"SYNTAX_ONLY");assert.equal(r.drainObserved,false);
  assert.equal(Object.hasOwn(r,"promote"),false);assert.equal(c.parentSubmissionGate(),"BLOCK");
  assert.equal(c.observeDrain(drain()),true);assert.equal(c.snapshot().drainObserved,true);
  assert.equal(c.parentSubmissionGate(),"BLOCK");
});
test("late completion after rejection sticky, no later STOP",()=>{
  const {c}=create();duplicate(c);
  assert.equal(c.observe(terminal(2)).state,"REJECTED");assert.equal(c.takeStopIntent(),null);
  assert.equal(c.snapshot().drainObserved,false);assert.equal(c.observeDrain(drain()),true);
  assert.equal(c.observeDrain(drain()),false);assert.equal(c.observe(delta(3,"{}")).state,"REJECTED");
});
test("physical drain identity and independent receipt, no early release",()=>{
  const {c}=create();assert.equal(c.observeDrain(drain()),false);duplicate(c);
  assert.equal(c.observeDrain(drain({...base,engineGeneration:"other"})),false);
  assert.equal(c.observeDrain({binding:base,evidence_sha:"a".repeat(64),physical_released:false}),false);
  const d=create({verifyPhysicalDrain:()=>false}).c;duplicate(d);
  assert.equal(d.observeDrain(drain()),false);assert.equal(d.snapshot().drainObserved,false);
  assert.equal(c.observeDrain(drain()),true);
});
test("visible terminal length/incomplete syntax rejected without stop",()=>{
  for(const [text,finish] of [["{}","length"],["{","stop"]]){
    const {c}=create();c.observe(delta(0,text!));assert.equal(c.observe(terminal(1,finish)).state,"REJECTED");
    assert.equal(c.takeStopIntent(),null);assert.equal(c.snapshot().drainObserved,false);
  }
});
test("unknown/extra keys and hidden-type event reject without reading contents",()=>{
  const {c}=create();const out=c.observe({kind:"reasoning",binding:base,seq:0,chunk:"secret"});
  assert.equal(out.state,"REJECTED");assert.equal(JSON.stringify(out).includes("secret"),false);
  const d=create().c;d.observe({...delta(0,"{}"),extra:1});assert.equal(d.snapshot().state,"REJECTED");
});
test("binding snapshot immutable, event evidence content hash only",()=>{
  const b={...base};let seen:unknown;
  const c=new MachineLeafController({optIn:true,lane:"raw-machine-json",binding:b},{
    verifyEvent(e){seen=e;return true;},mayRequestStop:()=>true,verifyPhysicalDrain:()=>true});
  b.assignmentId="changed";c.observe(delta(0,"{}"));
  assert.equal(c.snapshot().state,"RECEIVING");assert.equal(Object.isFrozen(seen),true);
  assert.equal(JSON.stringify(seen).includes("{}"),false);
});

test("detached typed array fails closed",()=>{
  const {c}=create(); const bytes=new Uint8Array([0x7b]);
  structuredClone(bytes.buffer,{transfer:[bytes.buffer]});
  assert.equal(c.observe({kind:"visible_delta",binding:base,seq:0,chunk:bytes}).state,"REJECTED");
  assert.equal(c.parentSubmissionGate(),"BLOCK"); assert.equal(c.takeStopIntent(),null);
});

test("ambiguous event after verified reject removes pending STOP intent",()=>{
 const {c}=create();duplicate(c);c.observe(delta(1,"{}"));
 assert.equal(c.snapshot().state,"REJECTED");assert.equal(c.snapshot().stopEligible,false);assert.equal(c.takeStopIntent(),null);
});
test("reentrant authorization cannot preserve stale intent",()=>{
 let c:MachineLeafController;
 c=create({mayRequestStop:()=>{c.observe(delta(2,"{}"));return true;}}).c;
 duplicate(c);assert.equal(c.takeStopIntent(),null);assert.equal(c.parentSubmissionGate(),"BLOCK");
});

test("reentrant physical drain predicate cannot latch release",()=>{
 let c:MachineLeafController;
 c=create({verifyPhysicalDrain:()=>{c.observe(delta(2,"{}"));return true;}}).c;
 duplicate(c);assert.equal(c.observeDrain(drain()),false);assert.equal(c.snapshot().drainObserved,false);
});
