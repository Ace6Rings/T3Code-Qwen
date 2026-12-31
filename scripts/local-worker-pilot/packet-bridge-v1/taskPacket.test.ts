import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {assemblePacket,verifyPacketBudget,scopeHash,fileSetHash,PacketError} from "./taskPacket.ts";
import type {Scope,FileAuthority,Snapshot,ParentContract,Budget,Observation,Range,Anchor,PacketPlan,TokenObservation} from "./taskPacket.ts";

const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64);
const sha=(b:string|Buffer)=>createHash("sha256").update(b).digest("hex");
const byte=(s:string)=>Buffer.byteLength(s);
function range(ref:string,src:string,start:number,end:number):Range{return {ref,start_byte:start,end_byte:end,sha256:sha(Buffer.from(src).subarray(start,end))};}
function anchor(ref:string,src:string,start:number,end:number,kind:"line"|"substring"="line"):Anchor{
  return {ref,kind,start_byte:start,end_byte:end,old_sha:sha(Buffer.from(src).subarray(start,end))};
}
function file(ref:string,path:string,src:string,ranges:readonly Range[],anchors:readonly Anchor[]):FileAuthority{
  return {ref,path,base_sha:sha(src),file_evidence:E,disclosure_evidence:H,ranges,anchors};
}
function snapshot(f:FileAuthority,src:string|Buffer):Snapshot{
  return {ref:f.ref,base_sha:f.base_sha,file_evidence:f.file_evidence,bytes_b64:Buffer.from(src).toString("base64")};
}
function scope(files:readonly FileAuthority[]):Scope{return {version:1,tenant:"private-tenant",project:"private-project",owner:"private-owner",
  task_id:"private-task",generation:H,clone_id:"private-clone",session_id:"private-session",consent_sha:E,
  issued_at:1,expires_at:1000,files};}
function obs(s:Scope,now=2):Observation{return {scope_sha:scopeHash(s),consent_sha:s.consent_sha,file_set_sha:fileSetHash(s),
  live_evidence:F,observed_at:now,revoked:false};}
const head="hidden metadata SECRET untouched\r\n",line="  export function parseRecord(){return 0;}\r\n",tail="other private tail\r\n";
const S=head+line+tail,START=byte(head),END=START+byte(line),OLDEND=END-2;
const A=file("f1","private/path/parser.js",S,[range("r1",S,START,END)],[anchor("a1",S,START,OLDEND)]);
const BASE=scope([A]),SNAPS=[snapshot(A,S)];
const P:ParentContract={text:"Change the authorized record parser behavior; preserve export.",disclosure_evidence:H,
  symbols:[{file_ref:"f1",range_ref:"r1",literal:"parseRecord",sha256:sha("parseRecord")}]};
const B:Budget={max_packet_bytes:65536,max_packet_tokens:8192,tokenizer_sha:F};
function run(s=BASE,ss:readonly Snapshot[]=SNAPS,p=P,b=B,o=obs(s),now=2){return assemblePacket(s,ss,p,b,o,now);}
function body(p:PacketPlan){return JSON.parse(Buffer.from(p.packet_b64,"base64").toString("utf8"));}
function tok(p:PacketPlan,actual_tokens=100,kw:Partial<TokenObservation>={}):TokenObservation{
  return {packet_sha:p.packet_sha,tokenizer_sha:F,actual_tokens,count_evidence:H,...kw};
}
test("exact excerpt only, neutral aliases, private handoff and CRLF preserved",()=>{
  const p=run(),packet=Buffer.from(p.packet_b64,"base64").toString("utf8"),d=body(p);
  assert.equal(p.status,"READY_FOR_TOKENIZE");assert.equal(p.alias_translation_required,true);
  assert.equal(d.patch_path_namespace,"neutral-file-ref-only");assert.equal(d.files[0].excerpts[0].text,line);
  assert.equal(d.files[0].anchors[0].start_byte,0);assert.equal(d.files[0].anchors[0].end_byte,byte(line)-2);
  assert.equal(p.source_excerpt_bytes,byte(line));assert.equal(p.packet_sha,sha(packet));
  for(const privateValue of ["private/path/parser.js","private-tenant","private-owner","private-project",
       "private-clone","private-session","private-task",A.base_sha,"SECRET","other private tail"]){
    assert(!packet.includes(privateValue));
  }
  assert.equal(p.private_handoff[0].path,A.path);
  assert.deepEqual(p.private_handoff[0].allowed_old_sha,[sha(line.slice(0,-2))]);
  assert.equal(p.private_handoff[0].anchors[0].start_byte,START);
});
test("parent contract must use aliases, not private canonical path",()=>{
  assert.throws(()=>run(BASE,SNAPS,{...P,text:"Edit "+A.path}),PacketError);
  const p=run(BASE,SNAPS,{...P,text:"Edit f1 only"});assert.equal(body(p).contract,"Edit f1 only");
});
test("deterministic packet and provenance; output immutable",()=>{
  const a=run(),b=run();assert.equal(a.packet_sha,b.packet_sha);assert.equal(a.provenance_sha,b.provenance_sha);assert.equal(a.plan_sha,b.plan_sha);
  assert(Object.isFrozen(a));assert(Object.isFrozen(a.private_handoff[0].anchors));
  assert.throws(()=>{(a.private_handoff[0] as {path:string}).path="bad";},TypeError);
});
test("same file multiple exact sorted ranges and anchor offsets",()=>{
  const src="first();\nunused();\nlast();\n",r1=range("r1",src,0,9),r2=range("r2",src,19,27);
  const f=file("f1","src/two.js",src,[r1,r2],[anchor("a1",src,0,8),anchor("a2",src,19,26)]);
  const s=scope([f]),p=run(s,[snapshot(f,src)],{...P,symbols:[]});
  assert.deepEqual(body(p).files[0].excerpts.map((x:{text:string})=>x.text),["first();\n","last();\n"]);
  assert.deepEqual(p.private_handoff[0].allowed_old_sha,[sha("first();"),sha("last();")]);
});
test("four files, snapshot order independent, read-only reference no edit anchors",()=>{
  const files:string[]=["a();\n","b();\n","c();\n","d();\n"];
  const fa=files.map((src,i)=>file("f"+(i+1),"src/file"+i+".js",src,[range("r1",src,0,byte(src))],
    i===3?[]:[anchor("a1",src,0,byte(src)-1)]));
  const s=scope(fa),ss=fa.map((f,i)=>snapshot(f,files[i])),c={...P,symbols:[]};
  const p=run(s,ss,c),q=run(s,[...ss].reverse(),c);
  assert.equal(p.plan_sha,q.plan_sha);assert.equal(p.private_handoff.length,4);
  assert.deepEqual(p.private_handoff[3].allowed_old_sha,[]);
  const over=file("f5","src/fifth.js","e();\n",[range("r1","e();\n",0,5)],[]);
  assert.throws(()=>scopeHash(scope([...fa,over])),PacketError);
});
test("stale or mismatched base/file identity and missing extra snapshot reject",()=>{
  for(const bad of [{...SNAPS[0],base_sha:H},{...SNAPS[0],file_evidence:H},{...SNAPS[0],bytes_b64:Buffer.from("other").toString("base64")},
    {...SNAPS[0],ref:"f2"}]){
    assert.throws(()=>run(BASE,[bad]),PacketError);
  }
  assert.throws(()=>run(BASE,[]),PacketError);
  assert.throws(()=>run(BASE,[SNAPS[0],SNAPS[0]]),PacketError);
});
test("range start/end complete lines, UTF8 and CRLF boundaries",()=>{
  const src="π();\r\nend();\r\n",len=byte(src),first=byte("π();\r\n");
  for(const [start,end] of [[1,first],[0,first-1],[0,first-2],[first-1,len],[first,len-1]]){
    const f=file("f1","src/x.js",src,[range("r1",src,start,end)],[anchor("a1",src,0,first-2)]);
    assert.throws(()=>run(scope([f]),[snapshot(f,src)],{...P,symbols:[]}),PacketError);
  }
  const f=file("f1","src/x.js",src,[range("r1",src,0,first)],[anchor("a1",src,0,first-2)]);
  const p=run(scope([f]),[snapshot(f,src)],{...P,symbols:[]});assert.equal(body(p).files[0].excerpts[0].text,"π();\r\n");
});
test("range overlap/order/hash and anchor containment boundaries fail",()=>{
  const src="one();\ntwo();\nthree();\n",r1=range("r1",src,0,7),r2=range("r2",src,7,14);
  for(const ranges of [[range("r1",src,0,14),range("r2",src,7,14)],[{...r2,ref:"r1"},{...r1,ref:"r2"}],[{...r1,sha256:H}]]){
    const f=file("f1","src/x.js",src,ranges,[anchor("a1",src,0,6)]);
    assert.throws(()=>run(scope([f]),[snapshot(f,src)],{...P,symbols:[]}),PacketError);
  }
  const f=file("f1","src/x.js",src,[r1],[anchor("a1",src,7,13)]);
  assert.throws(()=>run(scope([f]),[snapshot(f,src)],{...P,symbols:[]}),PacketError);
});
test("ambiguous old line or substring and anchor hash reject",()=>{
  const src="same();\nother();\nsame();\n",r=range("r1",src,0,8);
  for(const a of [anchor("a1",src,0,7),anchor("a1",src,0,4,"substring"),{...anchor("a1",src,0,7),old_sha:H}]){
    const f=file("f1","src/x.js",src,[r],[a]);assert.throws(()=>run(scope([f]),[snapshot(f,src)],{...P,symbols:[]}),PacketError);
  }
});
test("required exact symbol present only in chosen excerpt, no fuzzy extraction",()=>{
  for(const symbol of ["SECRET","parserecord","parseRecord "]){
    const p={...P,symbols:[{...P.symbols[0],literal:symbol,sha256:sha(symbol)}]};
    assert.throws(()=>run(BASE,SNAPS,p),PacketError);
  }
  assert.throws(()=>run(BASE,SNAPS,{...P,symbols:[{...P.symbols[0],sha256:H}]}),PacketError);
});
test("current scope consent expiry and revoked/current file set fail",()=>{
  for(const change of [{scope_sha:H},{consent_sha:H},{file_set_sha:H},{revoked:true},{observed_at:10}]){
    assert.throws(()=>run(BASE,SNAPS,P,B,{...obs(BASE),...change} as Observation),PacketError);
  }
  assert.throws(()=>run(BASE,SNAPS,P,B,obs(BASE,2),8),PacketError);
  assert.throws(()=>run(BASE,SNAPS,P,B,obs(BASE,1000),1000),PacketError);
});
test("byte and aggregate excerpt budgets fail; token budget exact independent observation",()=>{
  assert.throws(()=>run(BASE,SNAPS,P,{...B,max_packet_bytes:10}),PacketError);
  const src="x".repeat(32769)+"\n",f=file("f1","src/large.js",src,[range("r1",src,0,byte(src))],[anchor("a1",src,0,32769,"substring")]);
  assert.throws(()=>run(scope([f]),[snapshot(f,src)],{...P,symbols:[]}),PacketError);
  const p=run();assert.equal(verifyPacketBudget(p,BASE,obs(BASE,3),3,tok(p)).status,"PACKET_COUNT_OK_NOT_DISPATCH_AUTHORITY");
  assert.throws(()=>verifyPacketBudget(p,BASE,obs(BASE),2,tok(p,8193)),PacketError);
  assert.throws(()=>verifyPacketBudget(p,BASE,obs(BASE),2,tok(p,0)),PacketError);
  assert.throws(()=>verifyPacketBudget(p,BASE,obs(BASE),2,tok(p,100,{packet_sha:H})),PacketError);
  assert.throws(()=>verifyPacketBudget(p,BASE,obs(BASE),2,tok(p,100,{tokenizer_sha:H})),PacketError);
  assert.throws(()=>verifyPacketBudget({...p},BASE,obs(BASE),2,tok(p)),PacketError);
  assert.throws(()=>verifyPacketBudget(p,BASE,obs(BASE),8,tok(p)),PacketError);
});
test("multi-file aggregate source and supplied-base byte caps",()=>{
  const srcs=["anchor-a;"+ "x".repeat(19990)+"\n","anchor-b;"+ "x".repeat(19990)+"\n"];
  const fs=srcs.map((src,i)=>file("f"+(i+1),"src/file"+i+".js",src,[range("r1",src,0,byte(src))],[anchor("a1",src,0,9,"substring")]));
  assert.throws(()=>run(scope(fs),fs.map((f,i)=>snapshot(f,srcs[i])),{...P,symbols:[]}),PacketError);
  const large=Array.from({length:3},(_,i)=>"code-"+i+"();\n"+"x".repeat(1400000));
  const lf=large.map((src,i)=>file("f"+(i+1),"src/large"+i+".js",src,[range("r1",src,0,10)],[anchor("a1",src,0,9)]));
  assert.throws(()=>run(scope(lf),lf.map((f,i)=>snapshot(f,large[i])),{...P,symbols:[]}),PacketError);
});
test("UTF8 invalid source, mixed newline, path traversal/device/absolute and alias reject",()=>{
  const bad=Buffer.from([255,10]);
  const f={...A,base_sha:sha(bad)};
  assert.throws(()=>run(scope([f]),[snapshot(f,bad)],{...P,symbols:[]}),PacketError);
  const mixed="one();\r\ntwo();\n",m=file("f1","src/mixed.js",mixed,[range("r1",mixed,0,byte(mixed))],[anchor("a1",mixed,0,6)]);
  assert.throws(()=>run(scope([m]),[snapshot(m,mixed)],{...P,symbols:[]}),PacketError);
  for(const path of ["../private","C:/private","/home/private","src\\file","src/con.js"]){
    assert.throws(()=>scopeHash(scope([{...A,path}])),PacketError);
  }
  assert.throws(()=>scopeHash(scope([{...A,ref:"private-name"}])),PacketError);
});
test("strict plain metadata no proxies, accessors, extra fields, noncanonical base64",()=>{
  assert.throws(()=>run(BASE,[{...SNAPS[0],bytes_b64:SNAPS[0].bytes_b64+"!"}]),PacketError);
  assert.throws(()=>scopeHash({...BASE,unknown:"x"} as Scope),PacketError);
  assert.throws(()=>scopeHash(new Proxy(BASE,{get(){throw Error("not read");}})),PacketError);
  const getter={...SNAPS[0]};Object.defineProperty(getter,"bytes_b64",{get(){throw Error("not read");},enumerable:true});
  assert.throws(()=>run(BASE,[getter]),PacketError);
});
