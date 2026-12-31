import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {compilePatch,PatchError} from "./compactPatch.ts";
import type {Contract,BaseSnapshot,FileAuthority,PatchPlan} from "./compactPatch.ts";

const H="a".repeat(64),A="src/parser.js",B="src/view.js",FENCE="`".repeat(3);
const sha=(s:string|Buffer)=>createHash("sha256").update(s).digest("hex");
const b64=(s:string|Buffer)=>Buffer.from(s).toString("base64");
const src=(path:string,data:string|Buffer):BaseSnapshot=>({path,sha256:sha(data),bytes_b64:b64(data)});
const authority=(base:BaseSnapshot,opts:Partial<FileAuthority>={}):FileAuthority=>({
  path:base.path,base_sha:base.sha256,indent_recovery:false,newline_for_no_eol:null,allowed_old_sha:null,...opts});
const edit=(path:string,old:string,replacement:string,kind:"line"|"substring"="line")=>({path,kind,old,replacement});
const raw=(...edits:ReturnType<typeof edit>[])=>JSON.stringify({protocol:"compact-patch-v2",edits});
function contract(bases:readonly BaseSnapshot[],response:string,options:Partial<Contract>={}):Contract{
  return {protocol:"compact-patch-v2",task_id:"gds-patch",generation:H,response_sha:sha(response),response_format:"raw-json",
          allowed:bases.map(b=>authority(b)),...options};
}
function run(bases:readonly BaseSnapshot[],response:string,options:Partial<Contract>={}):PatchPlan{
  return compilePatch(contract(bases,response,options),bases,b64(response));
}
function output(p:PatchPlan,path=A):string{return Buffer.from(p.files.find(f=>f.path===path)!.bytes_b64,"base64").toString("utf8");}
test("exact line, immutable planned bytes and digest",()=>{
  const b=src(A,"function f(){\n  return 1;\n}\n"),r=raw(edit(A,"  return 1;","  return 2;"));
  const p=run([b],r);assert.equal(output(p),"function f(){\n  return 2;\n}\n");
  assert.equal(p.strict_count,1);assert.equal(p.recovered_count,0);
  assert.equal(p.files[0].candidate_sha,sha(output(p)));assert(Object.isFrozen(p));assert(Object.isFrozen(p.files[0]));
  assert.throws(()=>{(p.files[0] as {bytes_b64:string}).bytes_b64="evil";},TypeError);
  assert.equal(p.base_manifest_sha,sha(JSON.stringify({[A]:b.sha256})));
  assert.equal(p.plan_sha,run([b],r).plan_sha);
});
test("CRLF line replacement preserves actual endings and final separator",()=>{
  const b=src(A,"function f(){\r\n  return 1;\r\n}\r\n");
  const p=run([b],raw(edit(A,"  return 1;","  const x = 2;\n  return x;")));
  assert.equal(output(p),"function f(){\r\n  const x = 2;\r\n  return x;\r\n}\r\n");
});
test("substring cannot split a CRLF pair or leave bare CR",()=>{
  const b=src(A,"a\r\nb");
  for(const [old,replacement] of [["\nb","X"],["\n","X"],["\n","\n"],["a\r","X"]]){
    assert.throws(()=>run([b],raw(edit(A,old,replacement,"substring"))),PatchError);
  }
  assert.equal(output(run([b],raw(edit(A,"\r\nb","X","substring")))),"aX");
});
test("unique substring exact bytes, UTF8 byte offsets, no fuzzy matching",()=>{
  const b=src(A,"// π\r\nconst x = 1;\r\n");
  const p=run([b],raw(edit(A,"x = 1","x = 22","substring")));
  assert.equal(output(p),"// π\r\nconst x = 22;\r\n");
  assert.equal(p.edits[0].start_byte,Buffer.byteLength("// π\r\nconst "));
  assert.equal(p.edits[0].end_byte,p.edits[0].start_byte+5);
  assert.throws(()=>run([b],raw(edit(A,"x=1","x=2","substring"))),PatchError);
});
test("leading-indent-only recovery preserves relative indentation CRLF",()=>{
  const b=src(A,"function f(){\r\n\t  return 1;\r\n}\r\n");
  const response=raw(edit(A,"  return 1;","  if (ready) {\n    return 2;\n  }"));
  assert.throws(()=>run([b],response),PatchError);
  const p=run([b],response,{allowed:[authority(b,{indent_recovery:true})]});
  assert.equal(output(p),"function f(){\r\n\t  if (ready) {\r\n\t    return 2;\r\n\t  }\r\n}\r\n");
  assert.equal(p.recovered_count,1);assert.equal(p.strict_count,0);
});
test("recovery never trims interior or trailing whitespace and rejects ambiguous lines",()=>{
  for(const data of ["  return  1;\n","  return 1; \n","  return 1;\n    return 1;\n"]){
    const b=src(A,data);
    assert.throws(()=>run([b],raw(edit(A,"return 1;","return 2;")),{allowed:[authority(b,{indent_recovery:true})]}),PatchError);
  }
  const b=src(A,"    result();\n");
  assert.throws(()=>run([b],raw(edit(A,"  result();","  f();\n}")),{allowed:[authority(b,{indent_recovery:true})]}),PatchError);
  assert.throws(()=>run([b],raw(edit(A,"\tresult();"," other();","substring")),{allowed:[authority(b,{indent_recovery:true})]}),PatchError);
});
test("strict ambiguity and overlapping matches reject",()=>{
  const b=src(A,"abc abc\nfoo\nfoo\n");
  for(const e of [edit(A,"abc","d","substring"),edit(A,"foo","bar")])assert.throws(()=>run([b],raw(e)),PatchError);
  const overlap=src(A,"aaaa\n");assert.throws(()=>run([overlap],raw(edit(A,"aa","b","substring"))),PatchError);
});
test("mixed edit overlaps reject, adjacent nonoverlap applies on original",()=>{
  const b=src(A,"hello world\n");
  assert.throws(()=>run([b],raw(edit(A,"hello world","z"),edit(A,"world","x","substring"))),PatchError);
  assert.throws(()=>run([b],raw(edit(A,"hello","x","substring"),edit(A,"lo world","y","substring"))),PatchError);
  const p=run([b],raw(edit(A,"hello","goodbye","substring"),edit(A," world"," JS","substring")));
  assert.equal(output(p),"goodbye JS\n");
});
test("two-file independent changes and unchanged allowed file hash binding",()=>{
  const a=src(A,"return 1;\n"),b=src(B,"view(1);\n");
  const p=run([a,b],raw(edit(B,"view(1);","view(2);"),edit(A,"return 1;","return 2;")));
  assert.equal(p.files.length,2);assert.equal(output(p,A),"return 2;\n");assert.equal(output(p,B),"view(2);\n");
  const single=run([a,b],raw(edit(A,"return 1;","return 2;")));
  assert.equal(single.files.length,1);
  assert.equal(single.candidate_manifest_sha,sha(JSON.stringify({[A]:sha("return 2;\n"),[B]:b.sha256})));
});
test("three and four exact files accepted within aggregate and edit caps",()=>{
  const bases=[A,B,"src/ui.js","src/style.css"].map((p,i)=>src(p,"old-"+i+"\n"));
  for(const n of [3,4]){
    const chosen=bases.slice(0,n),r=raw(...chosen.map((b,i)=>edit(b.path,"old-"+i,"new-"+i)));
    const p=run(chosen,r);assert.equal(p.files.length,n);assert.equal(p.strict_count,n);
    for(let i=0;i<n;i++)assert.equal(output(p,chosen[i].path),"new-"+i+"\n");
    assert.equal(p.protocol,"compact-patch-v2");
  }
});
test("four file all-or-nothing: over-cap, missing, unauthorized and ambiguous reject",()=>{
  const bases=[A,B,"src/ui.js","src/style.css"].map(p=>src(p,"old\n"));
  const extra=src("src/fifth.js","old\n");
  assert.throws(()=>run([...bases,extra],raw(edit(A,"old","new"))),PatchError);
  const r=raw(edit(A,"old","new"),edit(B,"old","new")),c=contract(bases,r);
  assert.throws(()=>compilePatch(c,bases.slice(0,3),b64(r)),PatchError);
  assert.throws(()=>run(bases,raw(edit(A,"old","new"),edit(extra.path,"old","new"))),PatchError);
  const ambiguous=[...bases.slice(0,3),src(bases[3].path,"old\nold\n")];
  assert.throws(()=>run(ambiguous,raw(...ambiguous.map(b=>edit(b.path,"old","new")))),PatchError);
  assert.throws(()=>run(bases,raw(...Array.from({length:9},()=>edit(A,"old","new")))),PatchError);
  assert.throws(()=>run(bases,raw(edit(A,"old","a".repeat(25000)),edit(B,"old","b".repeat(25000)))),PatchError);
});
test("prior implicit aggregate 4MiB base and candidate caps remain enforced",()=>{
  const paths=[A,B,"src/ui.js","src/style.css"];
  const over=paths.slice(0,3).map(p=>src(p,"x".repeat(1400000)+"abc"));
  assert.throws(()=>run(over,raw(edit(A,"abc","abcd","substring"))),PatchError);
  const full=paths.map(p=>src(p,"x".repeat(1024*1024-3)+"abc"));
  assert.throws(()=>run(full,raw(edit(A,"abc","abcd","substring"))),PatchError);
  const p=run(full,raw(edit(A,"abc","xyz","substring")));assert.equal(p.files.length,1);
});
test("one explicit versioned protocol; legacy changes aliases not accepted",()=>{
  const b=src(A,"old\n");
  for(const r of [JSON.stringify({changes:[{file:A,old:"old",new:"new"}]}),
    JSON.stringify({protocol:"compact-patch-v2",changes:[{file:A,old:"old",new:"new"}]}),
    JSON.stringify({edits:[edit(A,"old","new")]}),
    JSON.stringify({protocol:"compact-patch-v1",edits:[edit(A,"old","new")]}),
    JSON.stringify({protocol:"compact-patch-v2",edits:[{file:A,kind:"line",old:"old",new:"new"}]})]){
    assert.throws(()=>run([b],r),PatchError);
  }
  const r=raw(edit(A,"old","new"));assert.throws(()=>compilePatch({...contract([b],r),protocol:"compact-patch-v1" as Contract["protocol"]},[b],b64(r)),PatchError);
});
test("wrong path, traversal, aliases, unapproved old and symlink claim reject",()=>{
  const b=src(A,"foo();\n");
  for(const p of ["src/other.js","../secret.js","src/../parser.js","C:/parser.js","src\\parser.js","SRC/parser.js","src/con.js"]){
    assert.throws(()=>run([b],raw(edit(p,"foo();","bar();"))),PatchError);
  }
  assert.throws(()=>run([b],JSON.stringify({protocol:"compact-patch-v2",edits:[{...edit(A,"foo();","bar();"),symlink:false}]})),PatchError);
  assert.throws(()=>run([b],raw(edit(A,"foo();","bar();")),{allowed:[authority(b,{allowed_old_sha:[H]})]}),PatchError);
  assert.equal(output(run([b],raw(edit(A,"foo();","bar();")),{allowed:[authority(b,{allowed_old_sha:[sha("foo();")]})]})),"bar();\n");
  const upper=src("SRC/PARSER.JS","foo();\n");
  assert.throws(()=>run([b,upper],raw(edit(A,"foo();","bar();"))),PatchError);
});
test("single predeclared fenced wrapper only, raw mode never unwraps",()=>{
  const b=src(A,"foo();\n"),json=raw(edit(A,"foo();","bar();"));
  const wrapped=FENCE+"json\n"+json+"\n"+FENCE;
  assert.equal(output(run([b],wrapped,{response_format:"fenced-json"})),"bar();\n");
  const crlf=FENCE+"json\r\n"+json+"\r\n"+FENCE+"\r\n";
  assert.equal(output(run([b],crlf,{response_format:"fenced-json"})),"bar();\n");
  assert.throws(()=>run([b],wrapped),PatchError);
  for(const r of ["prose\n"+wrapped,wrapped+"\nexplain",wrapped+"\n"+wrapped,
    FENCE+"json\n"+wrapped+"\n"+FENCE,json,FENCE+"javascript\n"+json+"\n"+FENCE]){
    assert.throws(()=>run([b],r,{response_format:"fenced-json"}),PatchError);
  }
});
test("strict duplicate decoded keys, trailing data, extra fields and malformed JSON",()=>{
  const b=src(A,"foo();\n"),json=raw(edit(A,"foo();","bar();"));
  for(const r of [
    '{"protocol":"compact-patch-v2","edits":[],"edits":'+JSON.stringify([edit(A,"foo();","bar();")])+'}',
    '{"protocol":"compact-patch-v2","edits":[],"\\u0065dits":'+JSON.stringify([edit(A,"foo();","bar();")])+'}',
    '{"protocol":"compact-patch-v2","edits":[{"path":"'+A+'","path":"'+A+'","kind":"line","old":"foo();","replacement":"bar();"}]}',
    json+" "+json,json.slice(0,-1)+',"reason":"x"}',json.slice(0,-1)+',}',json.replace("bar();","\\ud800"),
    "[]","null",'{"edits":true}'
  ])assert.throws(()=>run([b],r),PatchError);
});
test("stale or mutable base, unauthorized snapshot set, response hash mismatch",()=>{
  const b=src(A,"foo();\n"),r=raw(edit(A,"foo();","bar();")),c=contract([b],r);
  assert.throws(()=>compilePatch(c,[{...b,bytes_b64:b64("evil")}],b64(r)),PatchError);
  assert.throws(()=>compilePatch(c,[{...b,sha256:H}],b64(r)),PatchError);
  assert.throws(()=>compilePatch(c,[src(B,"foo();\n")],b64(r)),PatchError);
  assert.throws(()=>compilePatch(c,[b],b64(r+" ")),PatchError);
  const mutable={...b};const p=compilePatch(c,[mutable],b64(r));mutable.bytes_b64=b64("bad");
  assert.equal(output(p),"bar();\n");
});
test("no-op strict and recovered, source without newline controlled",()=>{
  const b=src(A,"foo();\n");
  assert.throws(()=>run([b],raw(edit(A,"foo();","foo();"))),PatchError);
  const indent=src(A,"  foo();\n");
  assert.throws(()=>run([indent],raw(edit(A,"foo();","foo();")),{allowed:[authority(indent,{indent_recovery:true})]}),PatchError);
  const bare=src(A,"foo();");
  assert.throws(()=>run([bare],raw(edit(A,"foo();","bar();\nnext();"))),PatchError);
  assert.equal(output(run([bare],raw(edit(A,"foo();","bar();\nnext();")),{allowed:[authority(bare,{newline_for_no_eol:"crlf"})]})),"bar();\r\nnext();");
  assert.throws(()=>run([b],raw(edit(A,"foo();","bar();\n"))),PatchError);
});
test("invalid UTF8/base64, mixed newline files and size limits",()=>{
  const b=src(A,"foo();\n");
  assert.throws(()=>run([src(A,Buffer.from([0xff]))],raw(edit(A,"foo();","bar();"))),PatchError);
  assert.throws(()=>run([src(A,"foo();\r\nbar();\n")],raw(edit(A,"foo();","bar();"))),PatchError);
  assert.throws(()=>run([b],raw(edit(A,"foo();","x".repeat(32769)))),PatchError);
  assert.throws(()=>run([b]," ".repeat(65537)),PatchError);
  const r=raw(edit(A,"foo();","bar();"));assert.throws(()=>compilePatch(contract([b],r),[{...b,bytes_b64:b.bytes_b64+"!"}],b64(r)),PatchError);
});
test("runtime accessor/proxy metadata blocked before read",()=>{
  const b=src(A,"foo();\n"),r=raw(edit(A,"foo();","bar();")),c=contract([b],r);
  const proxy=new Proxy(c,{get(){throw Error("must not read proxy");}});
  assert.throws(()=>compilePatch(proxy,[b],b64(r)),PatchError);
  const getter={...b};Object.defineProperty(getter,"bytes_b64",{get(){throw Error("must not read");},enumerable:true});
  assert.throws(()=>compilePatch(c,[getter],b64(r)),PatchError);
  assert.throws(()=>compilePatch(c,new Array(1),b64(r)),PatchError);
});
