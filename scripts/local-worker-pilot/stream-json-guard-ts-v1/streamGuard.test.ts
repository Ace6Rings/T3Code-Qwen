import test from "node:test";
import assert from "node:assert/strict";
import {Guard,LIMITS} from "./streamGuard.ts";
const B=(x:string)=>Buffer.from(x,"utf8");
function check(raw:Uint8Array,chunks:Uint8Array[]=[raw],options:ConstructorParameters<typeof Guard>[0]={}) {
  const g=new Guard(options);
  for(const c of chunks){const r=g.feed(c);if(r.status==="REJECT")return r;}
  return g.finish();
}
test("duplicate before colon/value and sticky",()=>{
  const g=new Guard();
  assert.equal(g.feed(B('{"segments":[{"end":[1,2],')).status,"PENDING");
  assert.equal(g.feed(B('"end"')).reason,"duplicate_key");
  assert.equal(g.feed(B(':3}]}')).reason,"duplicate_key");
});
test("all splits of escaped-equivalent keys",()=>{
  for(const text of ['{"end":1,"\\u0065nd":2}','{"\\ud83d\\ude00":1,"😀":2}',
    '{"a\\/b":1,"a/b":2}','{"a\\n":1,"a\\u000a":2}']){
    const raw=B(text);
    for(let i=0;i<=raw.length;i++)
      assert.equal(check(raw,[raw.subarray(0,i),raw.subarray(i)]).reason,"duplicate_key");
  }
});
test("nested scopes single bytes",()=>{
  const raw=B('{"a":[{"end":1},{"end":2}],"end":{"end":3},"A":4}');
  assert.equal(check(raw,[...raw].map(b=>Uint8Array.of(b))).status,"VALID_SYNTAX");
});
test("valid literals numbers strings across every split",()=>{
  const raw=B('{"n":[-0,0.5,1E-2,3e+4,true,false,null,"x\\"y","\\u00e9"],"z":{}}');
  for(let i=0;i<=raw.length;i++)
    assert.equal(check(raw,[raw.subarray(0,i),raw.subarray(i)]).status,"VALID_SYNTAX");
});
test("invalid definite prefix",()=>{
  for(const text of ['[','null','{"a" 1','{"a":01','{"a":NaN','{"a":1.e','{"a":truex',
    '{"a":[1,]','{"a":1,}','{"a":"\\q','{"a":"\\u0z','{"a":"\u0001','{}{}'])
    assert.equal(new Guard().feed(B(text)).status,"REJECT",text);
});
test("incomplete stays pending until finish",()=>{
  for(const text of ['','  ','{','{"a"','{"a":','{"a":-','{"a":1E+','{"a":tru',
    '{"a":"\\u0','{"a":[1,','{"a":{']){
    const g=new Guard();assert.equal(g.feed(B(text)).status,"PENDING",text);
    assert.equal(g.finish().status,"REJECT",text);
  }
});
test("strict UTF8, unpaired escaped surrogate and BOM",()=>{
  for(const bad of [[0xff],[0xc0,0x80],[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],
    [0xe0,0x80,0x80],[0xf0,0x80,0x80,0x80]]) {
    const raw=Buffer.concat([B('{"a":"'),Buffer.from(bad),B('"}')]);
    assert.equal(check(raw,[...raw].map(b=>Uint8Array.of(b))).status,"REJECT");
  }
  assert.equal(check(B('{"\\ud800":1}')).status,"REJECT");
  assert.equal(new Guard().feed(B("\ufeff{}")).status,"REJECT");
  const g=new Guard();assert.equal(g.feed(Buffer.concat([B('{"a":"'),Buffer.from([0xf0,0x9f])])).status,"PENDING");
  assert.equal(g.finish().reason,"invalid_utf8");
});
test("definite invalid second UTF8 byte rejects before more bytes",()=>{
  for(const partial of [[0xe0,0x80],[0xed,0xa0],[0xf0,0x80],[0xf4,0x90]])
    assert.equal(new Guard().feed(Buffer.concat([B('{"a":"'),Buffer.from(partial)])).reason,"invalid_utf8");
});
test("partial nonascii outside normal string",()=>{
  for(const text of ['','{"a":','{"a":"\\','{"a":"\\u','{}'])
    assert.equal(new Guard().feed(Buffer.concat([B(text),Buffer.from([0xc2])])).status,"REJECT");
});
test("all bounds",()=>{
  assert.equal(new Guard({maxBytes:4}).feed(B('{"a":')).reason,"byte_limit");
  assert.equal(new Guard({maxDepth:1}).feed(B('{"a":{')).reason,"depth_limit");
  assert.equal(new Guard({maxKeys:1}).feed(B('{"a":1,"b"')).reason,"key_limit");
  assert.equal(new Guard().feed(B('{"'+'x'.repeat(LIMITS.keyChars+1)+'"')).reason,"key_limit");
  assert.equal(check(B('{"'+'😀'.repeat(LIMITS.keyChars)+'":1}')).status,"VALID_SYNTAX");
  assert.equal(new Guard().feed(B('{"'+'😀'.repeat(LIMITS.keyChars+1)+'"')).reason,"key_limit");
  for(const options of [{maxBytes:0},{maxDepth:33},{maxKeys:4097},{maxBytes:NaN},{maxBytes:true as unknown as number}])
    assert.throws(()=>new Guard(options));
});
test("complete prefix and explicit finish",()=>{
  const g=new Guard();assert.equal(g.feed(B("{}")).status,"COMPLETE_PREFIX");
  assert.equal(g.feed(B(" \n")).status,"COMPLETE_PREFIX");assert.equal(g.finish().status,"VALID_SYNTAX");
  assert.equal(g.feed(B("x")).reason,"after_finish");
});
test("invalid input and immutable result",()=>{
  assert.equal(new Guard().feed("bad" as unknown as Uint8Array).reason,"invalid_input");
  assert.equal(new Guard().feed(new Proxy(B("{}"),{})).reason,"invalid_input");
  assert.equal(new Guard().feed(new Uint8Array(new SharedArrayBuffer(2))).reason,"invalid_input");
  assert.equal(Object.isFrozen(new Guard().feed(B("{}"))),true);
  assert.equal(Object.isFrozen(LIMITS),true);
  const f=B("{}x"); Object.defineProperty(f,"byteLength",{value:2});
  assert.equal(new Guard().feed(f).status,"REJECT");
});
test("100 deterministic random valid objects and one-byte chunks",()=>{
  let seed=743;const rnd=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  const vals=[null,true,false,-1,0,1.25,-2.5e10,"😀","a\\b","\n",[],{}];
  for(let j=0;j<100;j++){
    const obj:Record<string,unknown>={};
    for(let i=0,n=rnd(13);i<n;i++)obj["k"+i]=vals[rnd(vals.length)];
    const raw=B(JSON.stringify(obj));
    assert.equal(check(raw,[...raw].map(b=>Uint8Array.of(b))).status,"VALID_SYNTAX");
  }
});
test("no raw key or authority in observation",()=>{
  const out=new Guard().feed(B('{"secret-key":1,"secret-key"'));
  assert.equal(JSON.stringify(out).includes("secret-key"),false);
  assert.equal(out.advisory_only,true);
});
