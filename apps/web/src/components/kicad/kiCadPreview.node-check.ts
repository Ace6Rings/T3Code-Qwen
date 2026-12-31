// SPDX-License-Identifier: MIT
import test from "node:test";
import assert from "node:assert/strict";
import { parseReceipt, validatePng, validateReport, snapshotState, summarize, MAX_REPORT_BYTES, MAX_RECEIPT_BYTES } from "./kiCadPreview.ts";
const enc=(s:string)=>new TextEncoder().encode(s);
const H="a".repeat(64), G="b".repeat(64);
const seed={version:"kicad-preview-v1",scope:"dual_led",snapshot_sha256:H,artifact_sha256:G,artifact_kind:"report",native_version:"9.0.7",checks:[{kind:"erc",errors:0,warnings:1,excluded:0,unconnected:null,parity:null}],advisory_count:2};
const receipt=()=>parseReceipt(enc(JSON.stringify(seed)));
const parse=(o:unknown)=>parseReceipt(enc(JSON.stringify(o)));
test("canonical receipt is immutable and produces explicit claims, never acceptance",()=>{
  const r=receipt();
  assert(Object.isFrozen(r)&&Object.isFrozen(r.checks)&&Object.isFrozen(r.checks[0]));
  const s=summarize(r,G,"report","unchanged");
  assert.equal(parse({...seed,native_version:"10.0.4"}).native_version,"10.0.4");
  assert.match(s,/imported, unauthenticated/); assert.match(s,/warnings=1/); assert.match(s,/Advisory findings count: 2/); assert.match(s,/Independently verify/);
});
test("rejects duplicate and noncanonical JSON, unrecognized keys",()=>{
  assert.throws(()=>parseReceipt(enc(JSON.stringify(seed).replace('"scope":"dual_led"','"scope":"first","scope":"dual_led"'))));
  assert.throws(()=>parseReceipt(enc(JSON.stringify(seed,null,2))));
  assert.throws(()=>parse({...seed,path:"C:/private"}));
  assert.throws(()=>parseReceipt(enc(" ".repeat(MAX_RECEIPT_BYTES+1))));
});
test("scope, version, native version and digests are strict",()=>{
  for(const o of [{scope:"../secret"},{scope:"abc\\def"},{version:"v2"},{native_version:"11.0.4"},{snapshot_sha256:"bogus"},{artifact_kind:"svg"}]) assert.throws(()=>parse({...seed,...o}));
});
test("native claims remain typed bounded and distinct; zero checks unsupported",()=>{
  for (const changes of [{checks:[]},{checks:[seed.checks[0],seed.checks[0]]},{advisory_count:-1},{checks:[{...seed.checks[0],errors:1.5}]},{checks:[{...seed.checks[0],unconnected:0}]},{checks:[{...seed.checks[0],parity:0}]},{checks:[{...seed.checks[0],kind:"simulation"}]}]) assert.throws(()=>parse({...seed,...changes}));
});
test("DRC parity and unknown exclusions remain distinct",()=>{
  const r=parse({...seed,checks:[{kind:"drc",errors:1,warnings:2,excluded:null,unconnected:3,parity:18}]});
  const s=summarize(r,G,"report","unchanged"); assert.match(s,/errors=1; warnings=2; excluded=unknown; unconnected=3; parity=18/);
});
test("wrong artifact or stale context cannot produce summary",()=>{
  for(const [digest,kind,state] of [[H,"report","unchanged"],[G,"png","unchanged"],[G,"report","stale"]] as const) assert.throws(()=>summarize(receipt(),digest,kind,state));
  assert.equal(snapshotState({mutation:"a",revision:"b"},{mutation:"a",revision:"c"}),"stale");
  assert.equal(snapshotState({mutation:null,revision:"b"},{mutation:null,revision:"b"}),"unverified");
  assert.equal(snapshotState({mutation:"a",revision:"b"},{mutation:"a",revision:"b"}),"unchanged");
});
test("revision A→B→A stays stale until a new explicit import",()=>{
  const a={mutation:"a",revision:"a"}, b={mutation:"b",revision:"b"};
  const first=snapshotState(a,a);
  assert.equal(first,"unchanged");
  const changed=snapshotState(a,b);
  assert.equal(changed,"stale");
  assert.equal(snapshotState(a,a,changed==="stale"),"stale");
  assert.equal(snapshotState(a,a,false),"unchanged");
  assert.equal(snapshotState(a,{mutation:null,revision:null}),"stale");
  assert.equal(snapshotState({mutation:null,revision:null},{mutation:null,revision:null}),"unverified");
});
test("plain report strict UTF8 and size; HTML stays plain text",()=>{
  assert.equal(validateReport(enc("<script>alert(1)</script>")),"<script>alert(1)</script>");
  assert.throws(()=>validateReport(new Uint8Array([255,255]))); assert.throws(()=>validateReport(enc("\u0000"))); assert.throws(()=>validateReport(new Uint8Array(MAX_REPORT_BYTES+1)));
});
// Tiny structurally valid PNG container, not a decoded image proof. Browser decoder
// is independent. The test models only the admission bounds/chunk checks.
function chunk(kind:string,data:number[]=[]):number[]{
  return [0,0,0,data.length,...Array.from(kind,c=>c.charCodeAt(0)),...data,0,0,0,0];
}
const header=(w:number,h:number)=>[137,80,78,71,13,10,26,10,...chunk("IHDR",[w>>>24,(w>>>16)&255,(w>>>8)&255,w&255,h>>>24,(h>>>16)&255,(h>>>8)&255,h&255,8,2,0,0,0])];
const png=(w:number,h:number,...extra:number[][])=>new Uint8Array([...header(w,h),...extra.flat(),...chunk("IDAT",[0]),...chunk("IEND")]);
test("PNG bounded header and static chunk stream only",()=>{
  assert.deepEqual(validatePng(png(2,3)),{width:2,height:3});
  for(const value of [png(4097,1),png(4096,4096),png(0,1),png(1,1,chunk("acTL")),png(1,1,chunk("iTXt")),enc("<svg/>"),new Uint8Array([...png(1,1),1]),new Uint8Array([...header(1,1),...chunk("IEND")])]) assert.throws(()=>validatePng(value));
});