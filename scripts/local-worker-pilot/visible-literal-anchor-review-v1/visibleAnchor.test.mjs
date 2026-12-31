import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {reviewVisibleAnchor,VisibleReviewError} from "./visibleAnchor.ts";
import {compileAnchorPatch} from "../anchor-id-v1/anchorPatch.ts";
import {AnchorError} from "./anchorPatch.ts";
import {PatchError} from "../packet-bridge-v1/compactPatch.ts";
const H="a".repeat(64),sha=x=>createHash("sha256").update(x).digest("hex"),b64=x=>Buffer.from(x).toString("base64");
const raw=JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"return 2;"}]});
const fence="`".repeat(3),wrap=(x,nl="\n",tail=false)=>fence+"json"+nl+x+nl+fence+(tail?nl:"");
function fixture({source="π\nfunction f(){return 0;}\n",old="return 0;",mode="visible-one-json-fence",visible=mode==="visible-raw-json"?raw:wrap(raw)}={}){
 const b=Buffer.from(source),o=Buffer.from(old),start=b.indexOf(o),base={path:"src/example.js",sha256:sha(b),bytes_b64:b64(b)};
 const allowed=[{path:base.path,base_sha:base.sha256,newline_for_no_eol:null,anchors:[{id:"a1",start_byte:start,end_byte:start+o.length,old_sha:sha(o)}]}];
 const map={protocol:"anchor-patch-v1",task_id:"task",generation:H,allowed};
 const authority=Object.freeze({...map,anchor_map_sha:sha(JSON.stringify(map))}),visibleBytes=Buffer.isBuffer(visible)?visible:Buffer.from(visible),visibleSha=sha(visibleBytes);
 const approval={authority,mode,visibleResponseSha:visibleSha,explicitParentOptIn:true,currentPrivateAuthority:true,visibleOnly:true};
 const proof=Object.freeze({}),verify=p=>p===proof?approval:null;
 return {authority,bases:[base],mode,visibleBytes,visibleSha,approval,proof,verify};
}
function run(f){return reviewVisibleAnchor(f.authority,f.bases,f.mode,b64(f.visibleBytes),f.visibleSha,f.proof,f.verify)}
function fails(f){assert.throws(()=>run(f),e=>e instanceof VisibleReviewError||e instanceof AnchorError||e instanceof PatchError)}
const candidate=p=>Buffer.from(p.anchor_plan.compact_plan.files[0].bytes_b64,"base64").toString("utf8");
test("one exact visible JSON fence removed, visible vs normalized digest and private status",()=>{
 const f=fixture(),p=run(f);
 assert.equal(p.status,"PRIVATE_VISIBLE_REVIEW_ONLY_NOT_NATIVE_OR_APPLY");assert.equal(p.capture_source,"visible-only-native-provenance-unknown");
 assert.equal(p.normalization,"one-whole-json-fence-removed");assert.equal(p.visible_response_sha,f.visibleSha);
 assert.equal(p.normalized_response_sha,sha(raw));assert.notEqual(p.visible_response_sha,p.normalized_response_sha);
 assert.equal(p.visible_response_bytes,f.visibleBytes.length);assert.equal(p.normalized_response_bytes,Buffer.byteLength(raw));
 assert.equal(p.anchor_plan.raw_response_sha,p.normalized_response_sha);assert.equal(p.anchor_map_sha,f.authority.anchor_map_sha);
 assert.equal(candidate(p),"π\nfunction f(){return 2;}\n");assert.ok(Object.isFrozen(p));
 assert.ok(!("transport_evidence" in p)&&!("native_raw_response_sha" in p));
});
test("exact equivalence to existing compiler using normalized visible bytes, no code correction",()=>{
 const f=fixture(),p=run(f);
 const direct=compileAnchorPatch({...f.authority,response_sha:sha(raw)},f.bases,b64(raw));
 assert.deepEqual(p.anchor_plan,direct);
});
test("raw visible JSON explicit mode, digest same but still no native provenance",()=>{
 const f=fixture({mode:"visible-raw-json"}),p=run(f);
 assert.equal(p.normalization,"none");assert.equal(p.visible_response_sha,p.normalized_response_sha);
 assert.equal(p.capture_source,"visible-only-native-provenance-unknown");assert.equal(candidate(p),"π\nfunction f(){return 2;}\n");
});
test("LF/CRLF whole fences with optional exactly one same-EOL suffix; no internal trim",()=>{
 for(const nl of ["\n","\r\n"])for(const tail of [false,true]){
  const body="{"+nl+'  "protocol":"anchor-patch-v1",'+nl+'  "edits":[{"anchor":"a1","replacement":"return 2;"}]'+nl+"}";
  const f=fixture({visible:wrap(body,nl,tail)}),p=run(f);
  assert.equal(p.normalized_response_sha,sha(body));assert.equal(p.normalized_response_bytes,Buffer.byteLength(body));
  assert.equal(candidate(p),"π\nfunction f(){return 2;}\n");
 }
});
test("raw/fenced explicit modes have no automatic fallback",()=>{
 fails(fixture({mode:"visible-raw-json",visible:wrap(raw)}));
 fails(fixture({mode:"visible-one-json-fence",visible:raw}));
 const f=fixture();f.mode="auto";fails(f);
});
for(const [name,visible] of [
 ["leading prose","Here is JSON:\n"+wrap(raw)],["trailing prose",wrap(raw)+"\nDone"],["leading spaces"," "+wrap(raw)],
 ["leading newlines","\n"+wrap(raw)],["trailing spaces",wrap(raw)+" "],["extra final EOL",wrap(raw)+"\n\n"],
 ["uppercase language",fence+"JSON\n"+raw+"\n"+fence],["missing language",fence+"\n"+raw+"\n"+fence],
 ["extra info",fence+"json extra\n"+raw+"\n"+fence],["missing close",fence+"json\n"+raw],
 ["close same line",fence+"json\n"+raw+fence],["multiple fences",wrap(raw)+"\n"+wrap(raw)],
 ["nested fence",wrap(wrap(raw))],["ambiguous literal fence in fenced mode",wrap(JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:fence}]}))],
 ["mixed newline fence",fence+"json\r\n"+raw+"\n"+fence],["bare CR",fence+"json\r"+raw+"\r"+fence],["BOM","\ufeff"+wrap(raw)],
 ["invalid UTF8",Buffer.from([0xc0,0xaf])],["oversized"," ".repeat(65537)],["empty fence",wrap("")],
])test("reject "+name,()=>fails(fixture({visible})));
for(const [name,body] of [
 ["duplicate keys",'{"protocol":"anchor-patch-v1","protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x"}]}'],
 ["decoded duplicate keys",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","an\\u0063hor":"a1","replacement":"x"}]}'],
 ["extra metadata",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x",path:"other"}]})],
 ["extra top-level",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x"}],command:"echo no"})],
 ["extra JSON object",raw+raw],["trailing code",raw+"\ncode"],["unknown ID",raw.replace("a1","a2")],
 ["no-op",raw.replace("return 2;","return 0;")],
 ["wrong kind",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x",kind:"line"}]})],
 ["mixed decoded newlines",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x\r\ny\nz"}]})],
 ["lone surrogate",JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"\ud800"}]})],
])test("actual strict anchor compiler rejects "+name+" in both modes",()=>{
 fails(fixture({mode:"visible-raw-json",visible:body}));fails(fixture({visible:wrap(body)}));
});
test("raw JSON can legitimately contain triple-backtick replacement literal, no extraction",()=>{
 const body=JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:fence}]}),p=run(fixture({mode:"visible-raw-json",visible:body}));
 assert.equal(p.normalization,"none");assert.equal(candidate(p),"π\nfunction f(){"+fence+"}\n");
});
test("decoded replacement newline policy enforced by actual compiler, CRLF unchanged",()=>{
 const source="π\r\nfunction f(){return 0;}\r\n",body=JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x\r\ny"}]});
 assert.equal(candidate(run(fixture({source,visible:wrap(body,"\r\n")}))),"π\r\nfunction f(){x\r\ny}\r\n");
 const wrong=JSON.stringify({protocol:"anchor-patch-v1",edits:[{anchor:"a1",replacement:"x\ny"}]});
 fails(fixture({source,visible:wrap(wrong,"\r\n")}));
});
test("visible raw SHA must match exact bytes, no canonical base64 leniency",()=>{
 const f=fixture();f.visibleSha=H;fails(f);
 const g=fixture();assert.throws(()=>reviewVisibleAnchor(g.authority,g.bases,g.mode,b64(g.visibleBytes)+"\n",g.visibleSha,g.proof,g.verify),VisibleReviewError);
});
for(const mutate of [
 f=>f.approval.authority={...f.authority},f=>f.approval.mode="visible-raw-json",f=>f.approval.visibleResponseSha=H,
 f=>f.approval.explicitParentOptIn=false,f=>f.approval.currentPrivateAuthority=false,f=>f.approval.visibleOnly=false,
 f=>f.approval.native=true,f=>f.proof={},f=>f.verify=undefined,f=>f.verify=()=>{throw Error("private")},
 f=>f.authority={...f.authority},f=>f.bases[0].sha256=H,f=>f.bases[0].bytes_b64=b64("changed"),
 f=>f.authority.allowed[0].anchors[0].old_sha=H,
])test("parent opt-in and pinned current authority "+mutate.toString(),()=>{const f=fixture();mutate(f);fails(f)});
test("trusted callback cannot mutate exact pinned map into different candidate",()=>{
 const f=fixture();f.verify=()=>{f.authority.allowed[0].anchors[0].id="a2";return f.approval};fails(f);
 const g=fixture();g.verify=()=>{g.bases[0].bytes_b64=b64("changed");return g.approval};fails(g);
});
test("revoked proxy and accessor metadata fail closed",()=>{
 const f=fixture();const p=Proxy.revocable(f.authority,{});p.revoke();f.authority=p.proxy;fails(f);
 const g=fixture();Object.defineProperty(g.approval,"visibleResponseSha",{get(){throw Error("private")},enumerable:true});fails(g);
});
