import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {VisibleUtf8} from "./visibleUtf8.ts";
import {Guard} from "../stream-json-guard-ts-v1/streamGuard.ts";
const B=(s:string)=>Buffer.from(s,"utf8");
const hash=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
test("all UTF16 splits including high/low, digest and exact final",()=>{
  const text='{"k":"😀e\u0301é🚀"}';
  for(let i=0;i<=text.length;i++){
    const a=new VisibleUtf8({requireFinal:true});
    const x=a.push(text.slice(0,i)),y=a.push(text.slice(i));
    assert.equal(x.status,"CHUNK");assert.equal(y.status,"CHUNK");
    if(x.status!=="CHUNK"||y.status!=="CHUNK")assert.fail();
    assert.deepEqual(Buffer.concat([x.bytes,y.bytes]),B(text));
    assert.deepEqual(a.finish(text),{status:"COMPLETE",sha256:hash(text),byteCount:B(text).length,finalCompared:true,advisory_only:true});
  }
});
test("empty chunk can leave one high pending",()=>{
  const a=new VisibleUtf8();
  for(const c of ["\ud83d",""]){const r=a.push(c);assert.equal(r.status,"CHUNK");if(r.status==="CHUNK")assert.equal(r.bytes.length,0);}
  const r=a.push("\ude00");assert.equal(r.status,"CHUNK");if(r.status==="CHUNK")assert.deepEqual(r.bytes,B("😀"));
  const f=a.finish();assert.equal(f.status,"COMPLETE");if(f.status==="COMPLETE")assert.equal(f.finalCompared,false);
});
test("lone low or high followed nonlow rejects entire chunk and sticky",()=>{
  for(const invalid of ["a\ude00","a\ud83dx","\ud83d\ud83d"]){
    const a=new VisibleUtf8();assert.equal(a.push(invalid).status,"REJECT");assert.equal(a.push("correct").status,"REJECT");
  }
  const a=new VisibleUtf8();a.push("a\ud83d");assert.equal(a.push("x").status,"REJECT");assert.equal(a.push("\ude00").status,"REJECT");
});
test("trailing high at finish refuses",()=>{
  const a=new VisibleUtf8();a.push("\ud83d");
  assert.deepEqual(a.finish("😀"),{status:"REJECT",reason:"unpaired_surrogate",advisory_only:true});
});
test("exact text-end replacement or missing rejects",()=>{
  const a=new VisibleUtf8({requireFinal:true});a.push("original");
  const r=a.finish("modified");
  assert.equal(r.status,"REJECT");if(r.status==="REJECT")assert.equal(r.reason,"final_mismatch");
  const b=new VisibleUtf8({requireFinal:true});b.push("text");
  const q=b.finish();assert.equal(q.status,"REJECT");if(q.status==="REJECT")assert.equal(q.reason,"missing_final");
});
test("matching whole final is not appended",()=>{
  const a=new VisibleUtf8();a.push("abc");const r=a.finish("abc");
  assert.equal(r.status,"COMPLETE");if(r.status==="COMPLETE"){assert.equal(r.byteCount,3);assert.equal(r.sha256,hash("abc"));}
});
test("no normalization, replacement even canonical Unicode equivalent rejects",()=>{
  const a=new VisibleUtf8();a.push("e\u0301");
  const r=a.finish("é");assert.equal(r.status,"REJECT");
  const b=new VisibleUtf8();b.push("\r\n");assert.equal(b.finish("\n").status,"REJECT");
});
test("bounds UTF16 units and actual bytes including split surrogate",()=>{
  const a=new VisibleUtf8({maxUnits:2});a.push("😀");assert.equal(a.push("x").status,"REJECT");
  const b=new VisibleUtf8({maxBytes:3});b.push("\ud83d");const r=b.push("\ude00");
  assert.equal(r.status,"REJECT");if(r.status==="REJECT")assert.equal(r.reason,"byte_limit");
  const c=new VisibleUtf8({maxBytes:3});assert.equal(c.push("é").status,"CHUNK");assert.equal(c.push("é").status,"REJECT");
  const d=new VisibleUtf8({maxBytes:2});d.push("a");assert.equal(d.finish("abc").status,"REJECT");
  for(const options of [{maxUnits:0},{maxBytes:262145},{maxBytes:NaN},{requireFinal:"yes" as unknown as boolean}])assert.throws(()=>new VisibleUtf8(options));
});
test("final invalid UTF16, invalid input and after finish fail closed",()=>{
  const a=new VisibleUtf8();a.push("x");assert.equal(a.finish("\ud800").status,"REJECT");
  const b=new VisibleUtf8();assert.equal(b.push(1 as unknown as string).status,"REJECT");
  const c=new VisibleUtf8();c.push("abc");c.finish();assert.equal(c.finish("abc").status,"REJECT");
  const d=new VisibleUtf8();d.finish("");assert.equal(d.push("x").status,"REJECT");
});
test("reviewed Guard integration catches equivalent duplicate split across UTF16 chunks",()=>{
  const a=new VisibleUtf8(),g=new Guard();
  for(const c of ['{"\\ud83d\\ude00":1,"','\ud83d','\ude00"']){
    const r=a.push(c);if(r.status!=="CHUNK")assert.fail();
    const o=g.feed(r.bytes);
    if(c==="\ude00\"")assert.equal(o.reason,"duplicate_key");
  }
});
