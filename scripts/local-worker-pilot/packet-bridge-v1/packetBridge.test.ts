import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {assemblePacket,scopeHash,fileSetHash,PacketError} from "./taskPacket.ts";
import type {Scope,FileAuthority,Snapshot,ParentContract,Budget,Observation,TokenObservation,PacketPlan} from "./taskPacket.ts";
import {PatchError} from "./compactPatch.ts";
import {compilePacketBridge,BridgeError} from "./packetBridge.ts";
import type {DispatchBinding,ResponseReceipt} from "./packetBridge.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64);
const sha=(s:string|Buffer)=>createHash("sha256").update(s).digest("hex");
const b64=(s:string)=>Buffer.from(s).toString("base64");
const old="  export function parse(){return 0;}", source="private π head\r\n"+old+"\r\nprivate tail\r\n";
const refSource="const reference=1;\n";
const sources=[source,refSource,"helper();\n","finish();\n"];
const start=Buffer.byteLength("private π head\r\n"),end=start+Buffer.byteLength(old);
function entry(i:number,src:string,path:string,editable:boolean,oldStart=0,oldEnd=Buffer.byteLength(src)-1):FileAuthority{
  const b=Buffer.from(src);
  return {ref:"f"+i,path,base_sha:sha(src),file_evidence:E,disclosure_evidence:H,
    ranges:[{ref:"r1",start_byte:i===1?start:0,end_byte:i===1?end+2:b.length,sha256:sha(b.subarray(i===1?start:0,i===1?end+2:b.length))}],
    anchors:editable?[{ref:"a1",kind:"line",start_byte:oldStart,end_byte:oldEnd,old_sha:sha(b.subarray(oldStart,oldEnd))}]:[]};
}
const all=[entry(1,source,"src/real-parser.js",true,start,end),entry(2,refSource,"src/reference.js",false),
  entry(3,sources[2],"src/helper.js",true),entry(4,sources[3],"src/final.js",true)];
function scope(files=all.slice(0,2)):Scope{return {version:1,tenant:"tenant",project:"project",owner:"owner",
  task_id:"task",generation:H,clone_id:"clone",session_id:"native",consent_sha:E,issued_at:1,expires_at:200,files};}
function snaps(s:Scope):readonly Snapshot[]{return s.files.map((f,i)=>({ref:f.ref,base_sha:f.base_sha,file_evidence:f.file_evidence,bytes_b64:b64(sources[i])}))}
function obs(s:Scope,at=100):Observation{return {scope_sha:scopeHash(s),consent_sha:s.consent_sha,file_set_sha:fileSetHash(s),
  live_evidence:F,observed_at:at,revoked:false}}
const parent:ParentContract={text:"Fix authorized f1 behavior. f2 is reference only.",disclosure_evidence:H,symbols:[]};
const budget:Budget={max_packet_bytes:65536,max_packet_tokens:8192,tokenizer_sha:F};
const raw=(...edits:Array<{path:string;kind:"line"|"substring";old:string;replacement:string}>)=>JSON.stringify({protocol:"compact-patch-v2",edits});
const e1={path:"f1",kind:"line" as const,old,replacement:"  export function parse(){return 2;}"};
function setup(s=scope(),p=parent,format:"raw-json"|"fenced-json"="raw-json"){
  const ss=snaps(s),plan=assemblePacket(s,ss,p,budget,obs(s,98),98);
  const tok:TokenObservation={packet_sha:plan.packet_sha,tokenizer_sha:F,actual_tokens:100,count_evidence:H};
  const d:DispatchBinding={request_id:"req-1",generation:s.generation,session_id:s.session_id,scope_sha:scopeHash(s),packet_plan_sha:plan.plan_sha,
    packet_sha:plan.packet_sha,runtime_binding_sha:F,response_format:format,local_only:true,issued_at:98,expires_at:150};
  return {s,ss,p,plan,tok,d,live:obs(s)};
}
function receipt(d:DispatchBinding,response:string):ResponseReceipt{
  const {issued_at:_,expires_at:__,...common}=d;
  return {...common,status:"completed",raw_response_sha:sha(response),transport_evidence:E,completed_at:99};
}
const run=(x=setup(),r=raw(e1),rr=receipt(x.d,r),now=100)=>compilePacketBridge(x.plan,x.s,x.ss,x.p,x.live,x.tok,x.d,rr,b64(r),now);
const fails=(fn:()=>unknown)=>assert.throws(fn,e=>e instanceof BridgeError||e instanceof PacketError||e instanceof PatchError);
test("exact raw custody, path-only translation, reference-only preserved and CRLF UTF8 offsets",()=>{
  const x=setup(),r=raw(e1),b=run(x,r),translated=Buffer.from(b.translated_response_b64,"base64").toString();
  assert.equal(b.status,"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY");
  assert.equal(b.raw_response_sha,sha(r));assert.equal(b.translated_response_sha,sha(translated));assert.notEqual(b.raw_response_sha,b.translated_response_sha);
  assert.deepEqual(JSON.parse(translated),{protocol:"compact-patch-v2",edits:[{...e1,path:all[0].path}]});
  assert.equal(b.compact_plan.response_sha,b.translated_response_sha);
  assert.equal(b.reference_file_count,1);assert.equal(b.compact_plan.files.length,1);
  assert.equal(b.compact_plan.edits[0].start_byte,start);assert.equal(b.compact_plan.edits[0].end_byte,end);
  assert.equal(Buffer.from(b.compact_plan.files[0].bytes_b64,"base64").toString(),source.replace(old,e1.replacement));
  assert.equal(b.scoped_base_manifest_sha,sha(JSON.stringify({[all[0].path]:all[0].base_sha,[all[1].path]:all[1].base_sha})));
  assert.notEqual(b.scoped_base_manifest_sha,b.compact_plan.base_manifest_sha);
  assert(Object.isFrozen(b)&&Object.isFrozen(b.compact_plan.files));
  assert.equal(run(x,r).plan_sha,b.plan_sha); // pure repeat, never a dispatch/approval ledger
});
test("mixed four-file task with three authorized file aliases and frozen reference",()=>{
  const x=setup(scope(all)),r=raw(e1,{path:"f3",kind:"line",old:"helper();",replacement:"helper(1);"},
    {path:"f4",kind:"line",old:"finish();",replacement:"finish(2);"});const b=run(x,r);
  assert.equal(b.reference_file_count,1);assert.equal(b.compact_plan.files.length,3);
  assert.equal(new Set(b.compact_plan.files.map(f=>f.path)).size,3);
  assert(!b.compact_plan.files.some(f=>f.path===all[1].path));
});
test("unknown alias, reference-only alias, real path or alias case spoof rejected",()=>{
  const x=setup();
  for(const path of ["f2","f3","F1",all[0].path,"../f1","f01"])fails(()=>run(x,raw({...e1,path})));
});
test("unapproved old and kind substitution cannot escape exact anchor",()=>{
  const x=setup();
  // Same exact OLD globally unique, downstream hash-only gate would accept substring; bridge must reject kind.
  assert.throws(()=>run(x,raw({...e1,kind:"substring"})),(err:unknown)=>err instanceof BridgeError&&err.code==="compiled-anchor-scope");
  fails(()=>run(x,raw({...e1,old:"private tail"})));
  fails(()=>run(x,raw({...e1,old:old.slice(2)})));
});
test("raw digest binding and strict duplicate JSON keys, format, schema and protocol",()=>{
  const x=setup(),r=raw(e1),rr=receipt(x.d,r);
  fails(()=>run(x,raw({...e1,replacement:"changed"}),rr));
  const duplicate='{"protocol":"compact-patch-v2","edits":[{"path":"f1","pa\\u0074h":"f1","kind":"line","old":'+JSON.stringify(old)+',"replacement":"x"}]}';
  for(const bad of [duplicate,r+" trailing",JSON.stringify({edits:[e1]}),JSON.stringify({protocol:"compact-patch-v1",edits:[e1]}),
    JSON.stringify({protocol:"compact-patch-v2",edits:[{...e1,command:"no"}]})])fails(()=>run(x,bad));
  fails(()=>run(x,"\x60\x60\x60json\n"+r+"\n\x60\x60\x60"));
});
test("predeclared fenced response translates to strict raw compiler bytes only",()=>{
 const x=setup(scope(),parent,"fenced-json"),r="\x60\x60\x60json\r\n"+raw(e1)+"\r\n\x60\x60\x60";
 const b=run(x,r);assert.equal(b.raw_response_sha,sha(r));assert(!Buffer.from(b.translated_response_b64,"base64").toString().startsWith("\x60"));
 fails(()=>run(x,raw(e1)));
});
test("fresh snapshot evidence, including reference-only bytes, and parent text required",()=>{
 const x=setup();
 fails(()=>run({...x,ss:x.ss.slice(0,1)}));
 fails(()=>run({...x,ss:[x.ss[0],{...x.ss[1],bytes_b64:b64("reference changed\n")}]}));
 fails(()=>run({...x,ss:[x.ss[0],{...x.ss[1],file_evidence:H}]}));
 fails(()=>run({...x,p:{...x.p,text:"Different delegated instruction."}}));
 // Unchanged scope and response but fresh current observation can pass.
 assert.equal(run({...x,live:obs(x.s,99)}).raw_response_sha,sha(raw(e1)));
});
test("receipt cannot substitute request/digest/generation/session/runtime bindings",()=>{
 const x=setup(),r=raw(e1),rr=receipt(x.d,r);
 for(const change of [{request_id:"other"},{generation:F},{session_id:"other"},{scope_sha:F},{packet_plan_sha:F},
  {packet_sha:E},{runtime_binding_sha:E},{response_format:"fenced-json"},{local_only:false},{status:"cancelled"},{completed_at:101}]){
   fails(()=>run(x,r,{...rr,...change} as ResponseReceipt));
 }
 // Matching receipt with self-consistent wrong expected binding must still fail.
 for(const change of [{generation:F},{session_id:"other"},{scope_sha:F},{packet_plan_sha:F},{packet_sha:E}]){
   const d={...x.d,...change};fails(()=>run({...x,d},r,receipt(d,r)));
 }
});
test("issued packet object, scope generation, fresh live and tokenizer gate mandatory",()=>{
 const x=setup();
 fails(()=>run({...x,plan:{...x.plan}}));
 const s={...x.s,generation:F};fails(()=>run({...x,s,live:obs(s)}));
 fails(()=>run({...x,live:{...x.live,revoked:true} as Observation}));
 fails(()=>run({...x,live:obs(x.s,90)}));
 fails(()=>run({...x,tok:{...x.tok,tokenizer_sha:H}}));fails(()=>run({...x,tok:{...x.tok,actual_tokens:8193}}));
 fails(()=>run({...x,d:{...x.d,expires_at:100}}));
});
test("trusted metadata shape rejects proxies, accessors and extra fields without using them",()=>{
 const x=setup(),r=raw(e1),rr=receipt(x.d,r);
 fails(()=>run({...x,d:new Proxy(x.d,{get(){throw Error("proxy invoked")}})},r,rr));
 const bad={...rr};Object.defineProperty(bad,"raw_response_sha",{get(){throw Error("accessor invoked")},enumerable:true});
 fails(()=>run(x,r,bad));
 fails(()=>run(x,r,{...rr,other:"extra"} as ResponseReceipt));
});
