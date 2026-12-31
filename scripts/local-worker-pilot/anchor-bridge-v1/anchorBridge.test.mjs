import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {assemblePacket,assembleAnchorPacket,anchorMapForIssuedPlan,scopeHash,fileSetHash,verifyPacketBudget} from "./taskPacket.ts";
import {compilePacketBridge,compileAnchorPacketBridge,BridgeError} from "./packetBridge.ts";
import {assemblePacket as originalAssemble} from "../packet-bridge-v1/taskPacket.ts";
import {compilePacketBridge as originalCompile} from "../packet-bridge-v1/packetBridge.ts";
import {LeafBudget} from "../leaf-budget-v1/leafBudget.ts";
const H="a".repeat(64),E="b".repeat(64),F="c".repeat(64);
const sha=x=>createHash("sha256").update(x).digest("hex"),b64=x=>Buffer.from(x).toString("base64");
const source="π head\r\nfunction f(){return 0;}\r\nend\r\n",old="return 0;",refSource="const reference=1;\r\n";
const start=Buffer.from(source).indexOf(Buffer.from(old)),end=start+Buffer.byteLength(old);
const raw=(...edits)=>JSON.stringify({protocol:"anchor-patch-v1",edits});
const edit={anchor:"f1.a1",replacement:"return 2;"};
const ordinary=JSON.stringify({protocol:"compact-patch-v2",edits:[{path:"f1",kind:"substring",old,replacement:"return 2;"}]});
function fixture({mode="anchor",kind="substring",response=raw(edit),multiple=false}={}){
 const files=[{ref:"f1",path:"src/real-parser.js",base_sha:sha(source),file_evidence:E,disclosure_evidence:H,
  ranges:[{ref:"r1",start_byte:0,end_byte:Buffer.byteLength(source),sha256:sha(source)}],
  anchors:[{ref:"a1",kind,start_byte:start,end_byte:end,old_sha:sha(old)}]},
 {ref:"f2",path:"src/reference.js",base_sha:sha(refSource),file_evidence:E,disclosure_evidence:H,
  ranges:[{ref:"r1",start_byte:0,end_byte:Buffer.byteLength(refSource),sha256:sha(refSource)}],anchors:[]}];
 if(multiple)files[1].anchors=[{ref:"a1",kind:"substring",start_byte:0,end_byte:5,old_sha:sha("const")}];
 const scope={version:1,tenant:"tenant",project:"project",owner:"owner",task_id:"task",generation:H,clone_id:"clone",session_id:"native",consent_sha:E,issued_at:1,expires_at:200,files};
 const snapshots=files.map((f,i)=>({ref:f.ref,base_sha:f.base_sha,file_evidence:f.file_evidence,bytes_b64:b64(i?refSource:source)}));
 const parent={text:"Fix authorized anchor behavior; unanchored files reference only.",disclosure_evidence:H,symbols:[]};
 const budget={max_packet_bytes:65536,max_packet_tokens:8192,tokenizer_sha:F};
 const obs=at=>({scope_sha:scopeHash(scope),consent_sha:scope.consent_sha,file_set_sha:fileSetHash(scope),live_evidence:F,observed_at:at,revoked:false});
 const plan=(mode==="anchor"?assembleAnchorPacket:assemblePacket)(scope,snapshots,parent,budget,obs(98),98);
 const token={packet_sha:plan.packet_sha,tokenizer_sha:F,actual_tokens:100,count_evidence:H};
 const expected={request_id:"req-1",generation:scope.generation,session_id:scope.session_id,scope_sha:scopeHash(scope),packet_plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,runtime_binding_sha:F,
  response_format:mode==="anchor"?"anchor-patch-v1":"raw-json",local_only:true,
  ...(mode==="anchor"?{anchor_map_sha:plan.anchor_map_sha}:{}),issued_at:98,expires_at:150};
 const {issued_at,expires_at,...common}=expected;
 const completed={...common,status:"completed",raw_response_sha:sha(response),transport_evidence:E,completed_at:99};
 const ledger=new LeafBudget({id:"task",generation:H,classification:"mechanical",selection:"low",startedMs:0,limits:{maxCalls:1,maxOutput:32,maxWallMs:900,perCallOutput:32,repairCalls:0,repairOutput:0,repairWallMs:0,directParentTokens:100}});
 const lease=ledger.issue(10);assert.ok(lease&&Object.isFrozen(lease));
 const claim={binding:expected,receipt:completed,lease,oneUseAuthenticatedClaim:true,currentLease:true,drained:true,physicalAttempts:1,noRetry:true,noHistoryToolsOrExternalActions:true,exactLocalTarget:true,hardCapsEnforced:true,cancelled:false,finish:"stop",actualOutputTokens:20,completedMs:190,observedMs:200};
 // Mock only: exact private proof token and single consumption; no production authority.
 const proof=Object.freeze({});let used=false;
 const take=p=>{if(p!==proof||used)return null;used=true;return claim;};
 return {plan,scope,snapshots,parent,budget,live:obs(100),token,expected,completed,response,ledger,lease,claim,proof,take,now:100};
}
function run(f){return compileAnchorPacketBridge(f.plan,f.scope,f.snapshots,f.parent,f.live,f.token,f.expected,f.completed,b64(f.response),f.now,f.lease,f.proof,f.take)}
const fails=f=>assert.throws(()=>run(f));
test("new packet mode explicitly publishes neutral IDs, not private paths/map; original compact packet unchanged",()=>{
 const f=fixture(),text=Buffer.from(f.plan.packet_b64,"base64").toString(),p=JSON.parse(text);
 assert.equal(p.patch_protocol,"anchor-patch-v1");assert.equal(p.patch_path_namespace,"neutral-anchor-id-only");
 assert.equal(p.anchor_selection,"all-declared-ids-exactly-once");assert.equal(p.files[0].anchors[0].anchor_id,"f1.a1");
 assert.equal(p.files[1].anchors.length,0);assert.ok(!text.includes("src/real-parser.js")&&!text.includes("src/reference.js"));
 assert.ok(!text.includes(f.plan.anchor_map_sha));assert.ok(Object.isFrozen(f.plan));
 assert.equal(verifyPacketBudget(f.plan,f.scope,f.live,100,f.token).actual_tokens,100);
 const map=anchorMapForIssuedPlan(f.plan);assert.equal(map.length,1);assert.equal(map[0].anchors[0].id,"f1.a1");
 const c=fixture({mode:"compact",response:ordinary}),q=JSON.parse(Buffer.from(c.plan.packet_b64,"base64"));
 assert.equal(q.patch_protocol,"compact-patch-v2");assert.equal(q.patch_path_namespace,"neutral-file-ref-only");
 assert.ok(!("anchor_selection" in q)&&!("anchor_id" in q.files[0].anchors[0])&&!("anchor_map_sha" in c.plan));
 const oldPlan=compilePacketBridge(c.plan,c.scope,c.snapshots,c.parent,c.live,c.token,c.expected,c.completed,b64(c.response),100);
 assert.equal(oldPlan.status,"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY");
});
test("actual bridge/anchor compiler, real LeafBudget issue and settle; raw receipt preserved",()=>{
 const f=fixture(),receipt=structuredClone(f.completed),p=run(f);
 assert.equal(p.status,"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY");assert.equal(p.protocol,"packet-anchor-bridge-v1");
 assert.deepEqual(f.completed,receipt);assert.equal(p.raw_response_sha,sha(f.response));assert.notEqual(p.expanded_response_sha,p.raw_response_sha);
 assert.equal(p.anchor_map_sha,f.plan.anchor_map_sha);assert.equal(p.reference_file_count,1);
 assert.equal(p.anchor_plan.compact_plan.files.length,1);assert.equal(p.anchor_plan.compact_plan.edits[0].start_byte,start);
 assert.equal(Buffer.from(p.anchor_plan.compact_plan.files[0].bytes_b64,"base64").toString(),source.replace(old,"return 2;"));
 assert.equal(p.scoped_base_manifest_sha,sha(JSON.stringify({"src/real-parser.js":sha(source),"src/reference.js":sha(refSource)})));
 assert.notEqual(p.scoped_candidate_manifest_sha,p.scoped_base_manifest_sha);assert.ok(Object.isFrozen(p));
 f.ledger.complete({lease:f.lease,completedMs:p.completedMs,usage:p.usage,result:"complete",artifacts:1,artifactSha:p.plan_sha},p.observedMs);
 assert.equal(f.ledger.summary().state,"AWAIT_VERIFY");assert.equal(f.ledger.summary().actualOutputTokens,20);
 fails(f); // consumed proof, no second candidate.
});
test("multiple neutral IDs distinct per file, both originally authorized substrings",()=>{
 const f=fixture({multiple:true,response:raw({anchor:"f2.a1",replacement:"let"},edit)});
 const p=run(f);assert.equal(p.reference_file_count,0);
 assert.deepEqual(p.anchor_plan.compact_plan.files.map(x=>x.path),["src/real-parser.js","src/reference.js"]);
});
test("line anchor mode refused rather than broadening line-kind authorization",()=>{
 assert.throws(()=>fixture({kind:"line"}));
});
test("old compact bridge rejects anchor packet/receipt; anchor bridge refuses compact packet",()=>{
 const f=fixture();assert.throws(()=>compilePacketBridge(f.plan,f.scope,f.snapshots,f.parent,f.live,f.token,f.expected,f.completed,b64(f.response),100));
 const c=fixture({mode:"compact",response:ordinary});fails(c);
});
test("worker reference-only or real-path anchor cannot gain authority; all IDs mandatory",()=>{
 for(const response of [raw({anchor:"f2.a1",replacement:"bad"}),raw({anchor:"src/real-parser.js",replacement:"bad"}),raw({anchor:"f1.a1",replacement:"bad",path:"other"}),ordinary])
  fails(fixture({response}));
 fails(fixture({multiple:true,response:raw(edit)}));
});
for(const [name,mutate] of [
 ["cloned issued plan",f=>f.plan={...f.plan}],["old raw-json format",f=>f.expected.response_format="raw-json"],
 ["receipt old format",f=>f.completed.response_format="raw-json"],["wrong map commitment",f=>f.expected.anchor_map_sha=H],
 ["wrong receipt map",f=>f.completed.anchor_map_sha=H],["both wrong map",f=>{f.expected.anchor_map_sha=H;f.completed.anchor_map_sha=H}],
 ["wrong generation",f=>f.completed.generation=F],["wrong packet",f=>f.completed.packet_sha=H],
 ["wrong scope",f=>f.completed.scope_sha=H],["wrong runtime",f=>f.completed.runtime_binding_sha=H],
 ["wrong request",f=>f.completed.request_id="other"],["wrong raw digest",f=>f.completed.raw_response_sha=H],
 ["raw bytes changed",f=>f.response=raw({anchor:"f1.a1",replacement:"bad"})],["stale receipt",f=>f.now=150],
 ["stale live",f=>f.live.observed_at=90],["revoked consent",f=>f.live.revoked=true],["wrong tokenizer",f=>f.token.tokenizer_sha=H],
 ["no tokenizer",f=>f.token.actual_tokens=0],["over token input",f=>f.token.actual_tokens=8193],
 ["reference changed",f=>f.snapshots[1].bytes_b64=b64("changed")],["parent contract changed",f=>f.parent.text="different"],
 ["foreign file",f=>f.snapshots.pop()],["scope anchors changed",f=>f.scope.files[0].anchors[0].old_sha=H],
 ["nonlocal",f=>f.expected.local_only=false],["receipt extra authority",f=>f.completed.approved=true],
]) test("reject "+name,()=>{const f=fixture();mutate(f);fails(f)});
for(const [name,mutate] of [
 ["missing trusted verifier",f=>f.take=undefined],["no proof",f=>f.proof={}],["unknown proof",f=>f.take=()=>null],
 ["exception",f=>f.take=()=>{throw Error("private");}],["wrong binding identity",f=>f.claim.binding={...f.expected}],
 ["wrong receipt identity",f=>f.claim.receipt={...f.completed}],["foreign exact lease",f=>f.claim.lease=fixture().lease],
 ["not claimed",f=>f.claim.oneUseAuthenticatedClaim=false],["stale inactive lease",f=>f.claim.currentLease=false],["no drain",f=>f.claim.drained=false],
 ["two physical attempts",f=>f.claim.physicalAttempts=2],["retry",f=>f.claim.noRetry=false],["tool history",f=>f.claim.noHistoryToolsOrExternalActions=false],
 ["unknown target",f=>f.claim.exactLocalTarget=false],["no hard caps",f=>f.claim.hardCapsEnforced=false],
 ["cancelled",f=>f.claim.cancelled=true],["truncated",f=>f.claim.finish="length"],
 ["unknown tokens",f=>f.claim.actualOutputTokens=undefined],["over output cap",f=>f.claim.actualOutputTokens=33],
 ["zero output",f=>f.claim.actualOutputTokens=0],["late drain",f=>f.claim.observedMs=900],
 ["completed before lease",f=>f.claim.completedMs=9],["future completion",f=>f.claim.completedMs=201],
]) test("refuse "+name+" without successful receipt",()=>{const f=fixture();mutate(f);fails(f);assert.equal(f.ledger.summary().state,"ACTIVE");});
test("trusted callback cannot mutate already validated raw receipt or binding",()=>{
 const f=fixture();f.take=()=>{f.completed.raw_response_sha=sha(raw({anchor:"f1.a1",replacement:"changed"}));return f.claim};fails(f);
 const g=fixture();g.take=()=>{g.expected.runtime_binding_sha=H;g.completed.runtime_binding_sha=H;return g.claim};fails(g);
});
test("actual unknown usage known-drain stays outside candidate path; parent can settle existing ledger",()=>{
 const f=fixture();f.claim.actualOutputTokens=undefined;fails(f);
 f.ledger.complete({lease:f.lease,completedMs:190,usage:{kind:"unknown"},result:"failed",artifacts:0},200);
 assert.equal(f.ledger.summary().state,"ESCALATE");assert.equal(f.ledger.summary().unknownUsageCalls,1);
});

test("ordinary compact packet and private-plan output byte/hash-equivalent to exact prior implementation",()=>{
 const f=fixture({mode:"compact",response:ordinary});
 const issued=originalAssemble(f.scope,f.snapshots,f.parent,f.budget,{...f.live,observed_at:98},98);
 assert.deepEqual(f.plan,issued);
 const before=originalCompile(issued,f.scope,f.snapshots,f.parent,f.live,f.token,f.expected,f.completed,b64(f.response),100);
 const after=compilePacketBridge(f.plan,f.scope,f.snapshots,f.parent,f.live,f.token,f.expected,f.completed,b64(f.response),100);
 assert.deepEqual(after,before);
});
test("claimed completion accessors/proxies and extra unapproved metadata fail closed",()=>{
 const f=fixture();f.take=()=>new Proxy(f.claim,{get(){throw Error("proxy executed")}});fails(f);
 const g=fixture();Object.defineProperty(g.claim,"actualOutputTokens",{get(){throw Error("getter executed")},enumerable:true});fails(g);
 const h=fixture();h.claim.prompt="not allowed";fails(h);
});

test("trusted callback cannot replace otherwise-valid current live or tokenizer evidence",()=>{
 const f=fixture();f.take=()=>{f.token.actual_tokens=101;return f.claim};fails(f);
 const g=fixture();g.take=()=>{g.live.observed_at=99;return g.claim};fails(g);
 const h=fixture();h.take=()=>{h.token.count_evidence=E;return h.claim};fails(h);
});
test("even frozen, shape-correct but malformed lease rejected independently of callback",()=>{
 for(const attrs of [{generation:"bad"},{leafId:"../bad"},{seq:0},{seq:65},{phase:"other"},{effort:"auto"},{maxCompletionTokens:NaN},{maxCompletionTokens:1_000_001},{issuedMs:-1},{deadlineMs:NaN}]){
  const f=fixture();f.lease=Object.freeze({...f.lease,...attrs});f.claim.lease=f.lease;fails(f);
 }
});
