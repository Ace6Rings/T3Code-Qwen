import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {compileAnchorPatch,AnchorError} from "./anchorPatch.ts";
import {PatchError,compilePatch} from "../packet-bridge-v1/compactPatch.ts";
const H="a".repeat(64);
const sha=x=>createHash("sha256").update(x).digest("hex");
const bytes=x=>Buffer.from(x,"utf8");
const b64=x=>Buffer.from(x).toString("base64");
function file(path,source,needle,id="a1",policy=null){
 const base=bytes(source),old=bytes(needle),start=base.indexOf(old);
 return {base:{path,sha256:sha(base),bytes_b64:b64(base)},
   authority:{path,base_sha:sha(base),newline_for_no_eol:policy,anchors:[{id,start_byte:start,end_byte:start+old.length,old_sha:sha(old)}]}};
}
const json=(...edits)=>JSON.stringify({protocol:"anchor-patch-v1",edits});
const raw=(replacement="return 2;")=>json({anchor:"a1",replacement});
function bind(f){f.c.anchor_map_sha=sha(JSON.stringify({protocol:f.c.protocol,task_id:f.c.task_id,generation:f.c.generation,allowed:f.c.allowed.map(x=>({path:x.path,base_sha:x.base_sha,newline_for_no_eol:x.newline_for_no_eol,anchors:x.anchors.map(a=>({id:a.id,start_byte:a.start_byte,end_byte:a.end_byte,old_sha:a.old_sha}))}))}));return f}
function setup(f=file("src/example.js","π\nfunction f(){return 0;}\n","return 0;")){
 return bind({c:{protocol:"anchor-patch-v1",task_id:"task",generation:H,response_sha:H,anchor_map_sha:H,allowed:[f.authority]},bases:[f.base]});
}
function run(f=setup(),response=raw()){
 const r=Buffer.isBuffer(response)?response:bytes(response);
 return compileAnchorPatch({...f.c,response_sha:sha(r)},f.bases,b64(r));
}
function fails(f, response=raw()) {assert.throws(()=>run(f,response),e=>e instanceof AnchorError||e instanceof PatchError)}
const candidate=(plan)=>Buffer.from(plan.compact_plan.files[0].bytes_b64,"base64").toString("utf8");
test("exact UTF8 byte-bound anchor, compiler strict offset/hash and private plan only",()=>{
 const f=setup(),p=run(f);
 assert.equal(p.status,"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY");
 assert.equal(candidate(p),"π\nfunction f(){return 2;}\n");
 const a=f.c.allowed[0].anchors[0],bound=p.anchor_bindings[0],e=p.compact_plan.edits[0];
 assert.equal(e.start_byte,a.start_byte); assert.equal(e.end_byte,a.end_byte);
 assert.equal(bound.old_sha,a.old_sha);assert.equal(e.actual_old_sha,a.old_sha);
 assert.equal(e.replacement_sha,sha("return 2;"));assert.equal(p.compact_plan.recovered_count,0);
 assert.equal(p.raw_response_sha,sha(raw())); assert.notEqual(p.raw_response_sha,p.expanded_response_sha);
 assert.equal(p.expanded_response_sha,p.compact_plan.response_sha);assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.anchor_bindings));
});
test("matches actual direct compact compiler candidate for fixed authorized anchor",()=>{
 const f=setup(),p=run(f);
 const expanded=JSON.stringify({protocol:"compact-patch-v2",edits:[{path:"src/example.js",kind:"substring",old:"return 0;",replacement:"return 2;"}]});
 const direct=compilePatch({protocol:"compact-patch-v2",task_id:"task",generation:H,response_sha:sha(expanded),response_format:"raw-json",
 allowed:[{path:"src/example.js",base_sha:f.bases[0].sha256,indent_recovery:false,newline_for_no_eol:null,allowed_old_sha:[sha("return 0;")]}]},f.bases,b64(expanded));
 assert.equal(p.compact_plan.plan_sha,direct.plan_sha);assert.deepEqual(p.compact_plan,direct);
});
test("multiple explicit IDs, multi-file and reverse response order",()=>{
 const a=file("src/a.js","one\ntwo\n","one","a1"),b=file("src/b.js","red\nblue\n","blue","a2");
 const f=setup(a);f.c.allowed.push(b.authority);f.bases.push(b.base);bind(f);
 const p=run(f,json({anchor:"a2",replacement:"green"},{anchor:"a1",replacement:"three"}));
 assert.deepEqual(p.compact_plan.files.map(x=>Buffer.from(x.bytes_b64,"base64").toString()),["three\ntwo\n","red\ngreen\n"]);
 assert.deepEqual(p.anchor_bindings.map(x=>x.anchor),["a2","a1"]);
});
test("multiple non-overlap exact anchors in one file",()=>{
 const f=setup(file("f.js","first\nsecond\n","first","a1"));
 const other=file("f.js","first\nsecond\n","second","a2").authority.anchors[0];f.c.allowed[0].anchors.push(other);bind(f);
 assert.equal(candidate(run(f,json({anchor:"a2",replacement:"B"},{anchor:"a1",replacement:"A"}))),"A\nB\n");
});
test("arbitrary key order and escaped names accepted only exact decoded schema",()=>{
 const f=setup();
 assert.equal(candidate(run(f,'{"edits":[{"replacement":"return 2;","an\\u0063hor":"a1"}],"protocol":"anchor-patch-v1"}')),"π\nfunction f(){return 2;}\n");
});
for(const [name,response] of [
 ["duplicate protocol",'{"protocol":"anchor-patch-v1","protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x"}]}'],
 ["decoded duplicate protocol",'{"protocol":"anchor-patch-v1","pr\\u006ftocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x"}]}'],
 ["duplicate ID field",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","anchor":"a1","replacement":"x"}]}'],
 ["decoded duplicate replacement",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x","replace\\u006dent":"y"}]}'],
 ["worker path",json({anchor:"a1",replacement:"x",path:"other"})],["worker old",json({anchor:"a1",replacement:"x",old:"return 0;"})],
 ["worker kind",json({anchor:"a1",replacement:"x",kind:"line"})],["worker command",json({anchor:"a1",replacement:"x",command:"echo x"})],
 ["prototype key",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x","__proto__":{}}]}'],
 ["unknown anchor",json({anchor:"a2",replacement:"x"})],["path-like anchor",json({anchor:"../a1",replacement:"x"})],
 ["case mismatch",json({anchor:"A1",replacement:"x"})],["empty edits",json()],["duplicate selected IDs",json({anchor:"a1",replacement:"x"},{anchor:"a1",replacement:"y"})],
 ["no replacement",json({anchor:"a1"})],["not string",json({anchor:"a1",replacement:23})],["null replacement",json({anchor:"a1",replacement:null})],
 ["nested replacement",json({anchor:"a1",replacement:{text:"x"}})],["wrong protocol",raw().replace("anchor-patch-v1","compact-patch-v2")],
 ["trailing junk",raw()+"\nAI output"],["fence","\x60\x60\x60json\n"+raw()+"\n\x60\x60\x60"],["BOM","\ufeff"+raw()],
 ["trailing comma",'{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"x"},]}'],
 ["lone surrogate",json({anchor:"a1",replacement:"\ud800"})],["NUL",json({anchor:"a1",replacement:"\0"})],
 ["oversized replacement",json({anchor:"a1",replacement:"x".repeat(32769)})],
 ["oversized raw response"," ".repeat(65537)],["invalid UTF8",Buffer.from([0xc0,0xaf])],
 ["mixed replacement newline",json({anchor:"a1",replacement:"x\r\ny\nz"})],
 ["bare CR",json({anchor:"a1",replacement:"x\ry"})],["no-op",raw("return 0;")],
]) test("reject "+name,()=>fails(setup(),response));
test("injection-shaped text in replacement stays inert literal, never interpreted as metadata",()=>{
 const str='"}], "command":"echo no","path":"../x" /* literal */';
 const p=run(setup(),raw(str));
 assert.equal(candidate(p),"π\nfunction f(){"+str+"}\n"); assert.equal(p.compact_plan.files.length,1);
 assert.equal(p.compact_plan.files[0].path,"src/example.js");
});
test("raw response digest and canonical base64 exact",()=>{
 const f=setup(),r=raw();
 assert.throws(()=>compileAnchorPatch(f.c,f.bases,b64(r)),AnchorError);
 const c={...f.c,response_sha:sha(r)};
 assert.throws(()=>compileAnchorPatch(c,f.bases,b64(r)+"\n"),AnchorError);
});
for(const [name,mutate] of [
 ["stale base",f=>f.bases[0].sha256=H],["base bytes changed",f=>f.bases[0].bytes_b64=b64("evil")],
 ["anchor SHA",f=>f.c.allowed[0].anchors[0].old_sha=H],["anchor offset",f=>f.c.allowed[0].anchors[0].start_byte++],
 ["anchor outside base",f=>f.c.allowed[0].anchors[0].end_byte=10000],["empty range",f=>f.c.allowed[0].anchors[0].end_byte=f.c.allowed[0].anchors[0].start_byte],
 ["wrong path",f=>f.c.allowed[0].path="src/wrong.js"],["path case collision",f=>f.bases.push({...f.bases[0],path:"SRC/EXAMPLE.JS"})],
 ["stale authority base",f=>f.c.allowed[0].base_sha=H],["extra parent key",f=>f.c.allowed[0].anchors[0].command="no"],
 ["duplicate declared ID",f=>f.c.allowed[0].anchors.push({...f.c.allowed[0].anchors[0]})],
 ["wrong digest length",f=>f.c.generation=H+"\n"],["unknown newline policy",f=>f.c.allowed[0].newline_for_no_eol="auto"],
]) test("reject "+name,()=>{const f=setup();mutate(f);fails(f)});
test("ambiguous repeated old bytes and overlapping parent anchors reject",()=>{
 fails(setup(file("f.js","xxx xxx\n","xxx")));
 fails(setup(file("f.js","aaaa\n","aaa"))); // overlapping occurrence
 const f=setup(file("f.js","ABCDE\n","ABCD"));
 f.c.allowed[0].anchors.push(file("f.js","ABCDE\n","CDE","a2").authority.anchors[0]);
 fails(f,json({anchor:"a1",replacement:"X"},{anchor:"a2",replacement:"Y"}));
});
test("all declared IDs required, none omitted or repeated",()=>{
 const f=setup(file("f.js","one two\n","one","a1"));
 f.c.allowed[0].anchors.push(file("f.js","one two\n","two","a2").authority.anchors[0]);bind(f);
 fails(f,raw("X"));fails(f,json({anchor:"a1",replacement:"X"},{anchor:"a1",replacement:"Y"}));
});
test("CRLF preserved exactly, LF mismatch rejected (no implicit conversion)",()=>{
 const f=setup(file("f.js","head\r\nold\r\ntext\r\n","old"));
 assert.equal(candidate(run(f,raw("new\r\nline"))),"head\r\nnew\r\nline\r\ntext\r\n");
 fails(f,raw("new\nline"));
 const g=setup(file("f.js","head\nold\ntext\n","old"));fails(g,raw("new\r\nline"));
});
test("mixed base newlines and CRLF split reject",()=>{
 fails(setup(file("f.js","a\r\nold\n","old")));
 fails(setup(file("f.js","head\r\nold\r\n","\nold")));
 fails(setup(file("f.js","head\r\nold\r\n","old\r")));
});
test("no EOL base requires explicit parent style for inserted EOL",()=>{
 fails(setup(file("f.js","old","old")),raw("new\nline"));
 const f=setup(file("f.js","old","old","a1","lf"));
 assert.equal(candidate(run(f,raw("new\nline"))),"new\nline");
 fails(f,raw("new\r\nline"));
});
test("invalid UTF8 base or anchor split multibyte rejects",()=>{
 const f=setup(file("f.js","πx\n","π")); const b=bytes("πx\n");
 const a=f.c.allowed[0].anchors[0];a.start_byte=1;a.end_byte=2;a.old_sha=sha(b.subarray(1,2));fails(f);
 const bad=Buffer.from([255,0x78]);f.bases[0].bytes_b64=b64(bad);f.bases[0].sha256=sha(bad);f.c.allowed[0].base_sha=sha(bad);fails(f);
});
test("base size, old size, expanded response size, total replacement and anchor caps",()=>{
 fails(setup(file("f.js","x".repeat(2*1024*1024+1),"x")));
 fails(setup(file("f.js","x".repeat(12289),"x".repeat(12289))));
 const a="A".repeat(12288),b="B".repeat(12288);
 const f=setup(file("f.js",a+"\n"+b+"\n",a));
 f.c.allowed[0].anchors.push(file("f.js",a+"\n"+b+"\n",b,"a2").authority.anchors[0]);bind(f);
 fails(f,json({anchor:"a1",replacement:"x".repeat(25000)},{anchor:"a2",replacement:"y".repeat(25000)}));
 // Raw < 65KB and total-new <=49152 but expanded echo >65536.
 fails(f,json({anchor:"a1",replacement:"x".repeat(22000)},{anchor:"a2",replacement:"y".repeat(22000)}));
 const many=setup(file("f.js","0 1 2 3 4 5 6 7 8\n","0"));
 for(let i=1;i<9;i++)many.c.allowed[0].anchors.push(file("f.js","0 1 2 3 4 5 6 7 8\n",String(i),"b"+i).authority.anchors[0]);
 fails(many,raw("X"));
});
test("trusted metadata proxy/accessor rejected without invocation",()=>{
 const f=setup();f.c.allowed[0]=new Proxy(f.c.allowed[0],{get(){throw Error("proxy called")}});fails(f);
 const g=setup();Object.defineProperty(g.c.allowed[0].anchors[0],"old_sha",{get(){throw Error("getter called")},enumerable:true});fails(g);
});
test("synthetic 608-byte exact anchor reduces wire text, not semantic quality",()=>{
 const old="x".repeat(608),replacement="not semantically validated";
 const f=setup(file("solver.js","before\n"+old+"\nafter\n",old)),r=raw(replacement),p=run(f,r);
 const expanded=JSON.stringify({protocol:"compact-patch-v2",edits:[{path:"solver.js",kind:"substring",old,replacement}]});
 assert.ok(bytes(r).length<bytes(expanded).length);assert.equal(p.expanded_response_sha,sha(expanded));
 assert.equal(candidate(p),"before\n"+replacement+"\nafter\n");
});

test("predeclared map SHA binds exact authorized ID/range/base and newline policy",()=>{
 const f=setup(),pin=f.c.anchor_map_sha;assert.equal(run(f).anchor_map_sha,pin);
 f.c.allowed[0].anchors[0].id="a2";
 assert.throws(()=>run(f,json({anchor:"a2",replacement:"x"})),e=>e instanceof AnchorError&&e.code==="anchor-map-binding");
 const g=setup();g.c.allowed[0].newline_for_no_eol="lf";
 assert.throws(()=>run(g),e=>e instanceof AnchorError&&e.code==="anchor-map-binding");
});
