import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {reviewVisibleLiteralAnchor,reviewVisibleAnchor,VisibleReviewError} from "./visibleAnchor.ts";
import {compileAnchorPatch,AnchorError} from "./anchorPatch.ts";
import {compileAnchorPatch as originalCompile} from "../anchor-id-v1/anchorPatch.ts";
import {PatchError} from "../packet-bridge-v1/compactPatch.ts";
const H="a".repeat(64),sha=x=>createHash("sha256").update(x).digest("hex"),b64=x=>Buffer.from(x).toString("base64");
const oldA="return oldA;",oldB="return oldB;",replacementA="return newA; // π",replacementB="return newB;";
const literal=(...edits)=>JSON.stringify({protocol:"anchor-patch-v1",edits});
const pair=()=>literal({anchor:oldA,replacement:replacementA},{anchor:oldB,replacement:replacementB});
const corrected=()=>literal({anchor:"a1",replacement:replacementA},{anchor:"a2",replacement:replacementB});
function file(path,source,anchors,policy=null){
 const b=Buffer.from(source),base={path,sha256:sha(b),bytes_b64:b64(b)};
 return {base,authority:{path,base_sha:base.sha256,newline_for_no_eol:policy,
   anchors:anchors.map(([id,old])=>{const bytes=Buffer.from(old),start=b.indexOf(bytes);
     return {id,start_byte:start,end_byte:start+bytes.length,old_sha:sha(bytes)}})}};
}
function fixture({files=[
 file("a.js","// α\nfunction a(){"+oldA+"}\n",[["a1",oldA]]),
 file("b.js","function b(){"+oldB+"}\n",[["a2",oldB]])
],visible=pair(),mode="visible-all-anchor-old-text"}={}){
 const map={protocol:"anchor-patch-v1",task_id:"task",generation:H,allowed:files.map(f=>f.authority)};
 const authority=Object.freeze({...map,anchor_map_sha:sha(JSON.stringify(map))});
 const visibleBytes=Buffer.isBuffer(visible)?visible:Buffer.from(visible),visibleSha=sha(visibleBytes);
 const approval={authority,mode,visibleResponseSha:visibleSha,explicitParentOptIn:true,currentPrivateAuthority:true,visibleOnly:true};
 const proof=Object.freeze({}),verify=p=>p===proof?approval:null;
 return {authority,bases:files.map(f=>f.base),mode,visibleBytes,visibleSha,approval,proof,verify};
}
function run(f){return reviewVisibleLiteralAnchor(f.authority,f.bases,f.mode,b64(f.visibleBytes),f.visibleSha,f.proof,f.verify)}
function reject(f,code){
 assert.throws(()=>run(f),e=>(e instanceof AnchorError||e instanceof VisibleReviewError||e instanceof PatchError)&&(!code||e.code===code));
}
test("two unique BM-like one-line literal anchors: only IDs recovered, exact code bytes equal original strict compiler",()=>{
 const f=fixture(),p=run(f);
 assert.equal(p.status,"PRIVATE_VISIBLE_LITERAL_RECOVERY_REVIEW_ONLY_NOT_NATIVE_OR_APPLY");
 assert.equal(p.capture_source,"visible-only-native-provenance-unknown");assert.equal(p.visible_response_sha,sha(pair()));
 assert.equal(p.recovered_response_sha,sha(corrected()));assert.notEqual(p.visible_response_sha,p.recovered_response_sha);
 assert.equal(p.anchor_plan.raw_response_sha,p.recovered_response_sha);assert.equal(p.anchor_map_sha,f.authority.anchor_map_sha);
 assert.deepEqual(p.literal_bindings,[{anchor:"a1",old_sha:sha(oldA),replacement_sha:sha(replacementA)},
   {anchor:"a2",old_sha:sha(oldB),replacement_sha:sha(replacementB)}]);
 const direct=originalCompile({...f.authority,response_sha:sha(corrected())},f.bases,b64(corrected()));
 assert.deepEqual(p.anchor_plan,direct);
 assert.deepEqual(p.anchor_plan.compact_plan.files.map(x=>Buffer.from(x.bytes_b64,"base64").toString()),[
  "// α\nfunction a(){"+replacementA+"}\n","function b(){"+replacementB+"}\n"]);
 assert(Object.isFrozen(p)&&Object.isFrozen(p.literal_bindings));
 assert.ok(!("native_raw_response_sha" in p)&&!("transport_evidence" in p));
});
test("same-file two nonoverlapping unique old literal ranges preserve exact original strict ID plan",()=>{
 const source=oldA+"\n"+oldB+"\n";
 const f=fixture({files:[file("a.js",source,[["a1",oldA],["a2",oldB]])]});
 const p=run(f),direct=originalCompile({...f.authority,response_sha:sha(corrected())},f.bases,b64(corrected()));
 assert.deepEqual(p.anchor_plan,direct);assert.equal(Buffer.from(p.anchor_plan.compact_plan.files[0].bytes_b64,"base64").toString(),replacementA+"\n"+replacementB+"\n");
});
test("JSON escapes and CRLF replacement preserve decoded UTF8 code bytes and exact newline",()=>{
 const old="old π",replacement="next π\r\nline";
 const visible='{"protocol":"anchor-patch-v1","edits":[{"anchor":"old \\u03c0","replacement":"next \\u03c0\\r\\nline"}]}';
 const f=fixture({files:[file("a.js","head\r\n"+old+"\r\ntail\r\n",[["a1",old]])],visible});
 const p=run(f);assert.equal(p.literal_bindings[0].replacement_sha,sha(replacement));
 const expected=literal({anchor:"a1",replacement}),direct=originalCompile({...f.authority,response_sha:sha(expected)},f.bases,b64(expected));
 assert.deepEqual(p.anchor_plan,direct);assert.equal(Buffer.from(p.anchor_plan.compact_plan.files[0].bytes_b64,"base64").toString(),"head\r\n"+replacement+"\r\ntail\r\n");
});
test("strict existing ID mode never opportunistically recovers literal text; literal mode never accepts IDs",()=>{
 const f=fixture();
 assert.throws(()=>compileAnchorPatch({...f.authority,response_sha:f.visibleSha},f.bases,b64(f.visibleBytes)),AnchorError);
 assert.throws(()=>originalCompile({...f.authority,response_sha:f.visibleSha},f.bases,b64(f.visibleBytes)),e=>e.name==="AnchorError");
 reject(fixture({visible:corrected()}),"literal-id-or-mixed");
 const g=fixture();g.mode="visible-raw-json";reject(g,"mode");
 const h=fixture();h.approval.mode="visible-raw-json";reject(h,"visible-approval");
 assert.throws(()=>reviewVisibleAnchor(f.authority,f.bases,"visible-raw-json",b64(f.visibleBytes),f.visibleSha,f.proof,
  ()=>({...f.approval,mode:"visible-raw-json"})));
});
test("mixed ID and old text rejected, even if both could refer to authorized anchors",()=>{
 reject(fixture({visible:literal({anchor:"a1",replacement:replacementA},{anchor:oldB,replacement:replacementB})}),"literal-id-or-mixed");
 reject(fixture({visible:literal({anchor:oldA,replacement:replacementA},{anchor:"a2",replacement:replacementB})}),"literal-id-or-mixed");
});
test("exact old text equal to any authorized ID is ambiguous; reject even if actual source is that ID",()=>{
 reject(fixture({files:[file("a.js","a1\n",[["a1","a1"]])],visible:literal({anchor:"a1",replacement:"x"})}),"literal-ambiguity");
 reject(fixture({files:[file("a.js","a2\n",[["a1","a2"]]),file("b.js","another\n",[["a2","another"]])],visible:literal({anchor:"a2",replacement:"x"},{anchor:"another",replacement:"y"})}),"literal-ambiguity");
});
test("duplicate old literal across two approved files rejects globally",()=>{
 const same="legacy();";
 reject(fixture({files:[file("a.js",same+"\n",[["a1",same]]),file("b.js",same+"\n",[["a2",same]])],
  visible:literal({anchor:same,replacement:"x()"},{anchor:same,replacement:"y()"})}),"literal-ambiguity");
});
test("duplicate old occurrence outside approved ranges of same or another supplied file rejected",()=>{
 // file() authorizes first exact occurrence only. Second occurrence is outside the sole approved byte range.
 reject(fixture({files:[file("a.js",oldA+"\n// "+oldA+"\n",[["a1",oldA]])],
  visible:literal({anchor:oldA,replacement:"x"})}),"ambiguous-anchor");
 // file b authorizes only oldB. oldA appears in an unapproved comment in b's full pinned base.
 reject(fixture({files:[file("a.js",oldA+"\n",[["a1",oldA]]),file("b.js",oldB+"\n// "+oldA+"\n",[["a2",oldB]])],
  visible:pair()}),"literal-ambiguity");
 reject(fixture({files:[file("a.js","aaaa\n",[["a1","aaa"]])],visible:literal({anchor:"aaa",replacement:"x"})}),"ambiguous-anchor");
});
for(const [name,visible] of [
 ["unknown ID",literal({anchor:"a9",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["duplicate selected literal",literal({anchor:oldA,replacement:"x"},{anchor:oldA,replacement:"y"})],
 ["missing literal",literal({anchor:oldA,replacement:"x"})],
 ["extra literal",literal({anchor:oldA,replacement:"x"},{anchor:oldB,replacement:"y"},{anchor:"other",replacement:"z"})],
 ["trimmed/extra space",literal({anchor:oldA+" ",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["case changed",literal({anchor:oldA.toUpperCase(),replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["one character different",literal({anchor:"return olda;",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["unknown literal",literal({anchor:"unapproved source",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["no-op",literal({anchor:oldA,replacement:oldA},{anchor:oldB,replacement:"y"})],
 ["escaped duplicate key",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"return oldA;","an\\u0063hor":"return oldA;","replacement":"x"},{"anchor":"return oldB;","replacement":"y"}]}'],
 ["duplicate protocol",'{"protocol":"anchor-patch-v1","protocol":"anchor-patch-v1","edits":[{"anchor":"return oldA;","replacement":"x"},{"anchor":"return oldB;","replacement":"y"}]}'],
 ["extra key",literal({anchor:oldA,replacement:"x",path:"other"},{anchor:oldB,replacement:"y"})],
 ["extra top-level",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:oldA,replacement:"x"},{anchor:oldB,replacement:"y"}],command:"echo no"})],
 ["empty anchor",literal({anchor:"",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["non-string anchor",literal({anchor:5,replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["non-string replacement",literal({anchor:oldA,replacement:null},{anchor:oldB,replacement:"y"})],
 ["fenced","```json\n"+pair()+"\n```"],["prose","Here is JSON\n"+pair()],
 ["trailing JSON",pair()+pair()],["trailing text",pair()+" blah"],["invalid UTF8",Buffer.from([0xc0,0xaf])],
 ["lone surrogate",literal({anchor:"\ud800",replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["mixed physical newline",pair()+"\r\n\n"],["bare CR",pair()+"\r"],
 ["mixed replacement newline",literal({anchor:oldA,replacement:"x\r\ny\nz"},{anchor:oldB,replacement:"y"})],
 ["replacement CRLF wrong for LF base",literal({anchor:oldA,replacement:"x\r\ny"},{anchor:oldB,replacement:"y"})],
 ["bare CR replacement",literal({anchor:oldA,replacement:"x\ry"},{anchor:oldB,replacement:"y"})],
 ["oversize visible"," ".repeat(65537)],["oversize old",literal({anchor:"x".repeat(12289),replacement:"x"},{anchor:oldB,replacement:"y"})],
 ["oversize replacement",literal({anchor:oldA,replacement:"x".repeat(32769)},{anchor:oldB,replacement:"y"})],
])test("reject "+name,()=>reject(fixture({visible})));
for(const mutate of [
 f=>f.visibleSha=H,f=>f.approval.visibleResponseSha=H,f=>f.approval.authority={...f.authority},
 f=>f.approval.explicitParentOptIn=false,f=>f.approval.currentPrivateAuthority=false,f=>f.approval.visibleOnly=false,
 f=>f.approval.native=true,f=>f.proof={},f=>f.verify=undefined,f=>f.verify=()=>{throw Error("private")},
 f=>f.authority={...f.authority},f=>f.authority.allowed[0].anchors[0].old_sha=H,
 f=>f.authority.allowed[0].anchors[0].start_byte++,f=>f.authority.allowed[0].anchors[0].id="foo",
 f=>f.bases[0].sha256=H,f=>f.bases[0].bytes_b64=b64("changed"),f=>f.bases.pop(),
])test("reject stale/unapproved exact visible or authority "+mutate.toString(),()=>{const f=fixture();mutate(f);reject(f)});
test("global map mutation during approval callback can't alter pinned authority",()=>{
 const f=fixture();f.verify=()=>{f.authority.allowed[0].anchors[0].id="foo";return f.approval};reject(f);
 const g=fixture();g.verify=()=>{g.bases[0].bytes_b64=b64("changed");return g.approval};reject(g);
});
test("malformed/invalid UTF8 base and cross-code-point anchor reject",()=>{
 const f=fixture({files:[file("a.js","πx\n",[["a1","π"]])],visible:literal({anchor:"π",replacement:"X"})});
 f.authority.allowed[0].anchors[0].start_byte=1;f.authority.allowed[0].anchors[0].end_byte=2;reject(f);
 const g=fixture();g.bases[0].bytes_b64=b64(Buffer.from([255,1]));reject(g);
});
test("revoked proxy and approval accessor metadata fail closed",()=>{
 const f=fixture(),p=Proxy.revocable(f.authority,{});p.revoke();f.authority=p.proxy;reject(f);
 const g=fixture();Object.defineProperty(g.approval,"visibleResponseSha",{get(){throw Error("private")},enumerable:true});reject(g);
});

test("unknown ID-shaped literal equal to source is still ambiguous, never inferred as literal recovery",()=>{
 reject(fixture({files:[file("a.js","a9\n",[["a1","a9"]])],visible:literal({anchor:"a9",replacement:"x"})}),"literal-ambiguity");
 reject(fixture({files:[file("a.js","simple_identifier\n",[["a1","simple_identifier"]])],visible:literal({anchor:"simple_identifier",replacement:"x"})}),"literal-ambiguity");
 reject(fixture({visible:literal({anchor:"a9",replacement:"x"},{anchor:oldB,replacement:"y"})}),"literal-id-or-mixed");
});
