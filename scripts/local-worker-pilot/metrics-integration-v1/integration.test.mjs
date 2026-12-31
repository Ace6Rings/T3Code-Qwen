import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const root = Symbol.for("local.metrics.integration.mock");
let definition;
globalThis[root] = {
  Plugin: { define: x => x },
  Rpc: { define: x => { definition = x; return x; } },
  observe: null,
};
const imports = {
  "@opencode/plugin": "export const Plugin=globalThis[Symbol.for('local.metrics.integration.mock')].Plugin;",
  "@opencode/plugin/rpc": "export const Rpc=globalThis[Symbol.for('local.metrics.integration.mock')].Rpc;",
};
const loader = registerHooks({ resolve(specifier, ctx, next) {
  const stub = imports[specifier] ?? (specifier.endsWith("/localGenerationMetrics.ts")
    ? "export const observeLocalGenerationMetrics=(...a)=>globalThis[Symbol.for('local.metrics.integration.mock')].observe(...a);" : undefined);
  return stub ? { url: "data:text/javascript,"+encodeURIComponent(stub), shortCircuit:true } : next(specifier,ctx);
}});
const { default: plugin } = await import("../../local-generation-metrics-plugin.mjs");
loader.deregister();
const endpoint = "http://127.0.0.1:9931/v1/chat/completions";
const providerID = "local", modelID = "qwen";
const metrics = { decodeTokensPerSecond:45.25, decodeMs:1000, prefillTokensPerSecond:null,
  prefillMs:10, cachedTokens:null, promptTokens:10, apiOutputTokens:45 };
function fixture(overrides={}) {
  const handles = new Map(), calls = [], emitted = [], streams = [];
  const options = { endpoint, providerID, modelID, ...overrides.options };
  const dispose = name => ({ dispose: async () => {
    calls.push("dispose:"+name);
    if (overrides.failDispose?.includes(name)) throw Error(name);
    handles.delete(name);
  } });
  const ctx = {options,
    rpc:{register: async (schema, methods) => {
      calls.push("register");
      assert.equal(schema,definition); assert.deepEqual(methods,{});
      if (overrides.failSetup === "register") throw Error("register");
      return { ...dispose("rpc"), events:{emit:(name,payload) => {
        if (overrides.emitError==="sync") throw Error("emit");
        if (overrides.emitError==="async") return Promise.reject(Error("emit"));
        emitted.push({name,payload}); return Promise.resolve();
      }}};
    }},
    session:{hook:async (name,callback,filter) => {
      calls.push("hook:"+name);
      assert.deepEqual(filter,{providerID});
      if (overrides.failSetup===name) throw Error(name);
      handles.set(name,callback); return dispose(name);
    }}
  };
  globalThis[root].observe = (source,publish) => {
    if (overrides.observerPublishesEarly) publish(metrics);
    if (overrides.observerThrows) throw Error("observer");
    streams.push({source,publish});
    // Mock only; identity-stream forwarding, no real SSE parser.
    return source;
  };
  return {ctx,handles,calls,emitted,streams, invoke(name,event) {
    const fn=handles.get(name); assert.equal(typeof fn,"function"); return fn(event);
  }};
}
function request({sessionID="s", agent="build", variant="low", signal, kind="primary",
  url=endpoint, method="POST", provider=providerID, model=modelID}={}) {
  const req=new Request(url,{method,signal});
  return { sessionID,agent,kind,model:{providerID:provider,id:model,variant},request:req };
}
function response(ev,{url=endpoint,status=200,contentType="text/event-stream",body="data: fictional\n\n"}={}) {
  const res=new Response(body,{status,headers:{"content-type":contentType}});
  // Only explicit mock native URL. A constructed Response's real URL is empty.
  if (url!==undefined) Object.defineProperty(res,"url",{value:url});
  return {...ev,response:res};
}
function wrap(f, ev=request(), opt) {
  f.invoke("http.request",ev); const out=response(ev,opt); f.invoke("http.response",out); return out;
}

test("unchanged RPC schema exact property names and definitions", () => {
  const properties=definition.events.updated.schema;
  const number={type:"number",minimum:0}, opt={type:["number","null"],minimum:0}, stamp={type:"integer",minimum:0};
  assert.deepEqual(definition,{id:"t3.generation-metrics",methods:{},events:{updated:{schema:{
    type:"object",additionalProperties:false,required:["sessionID","model","metrics"],
    properties:{sessionID:{type:"string"},model:{type:"string"},metrics:{
      type:"object",additionalProperties:false,
      required:["decodeTokensPerSecond","decodeMs","prefillTokensPerSecond","prefillMs","cachedTokens","promptTokens","apiOutputTokens","requestStartedAt","observedAt"],
      properties:{decodeTokensPerSecond:number,decodeMs:number,prefillTokensPerSecond:opt,prefillMs:opt,cachedTokens:opt,promptTokens:opt,apiOutputTokens:opt,requestStartedAt:stamp,observedAt:stamp}
    }}
  }}}});
});
test("registration uses exact three hooks and byte-forward/mocked payload", async () => {
  const f=fixture(), stop=await plugin.setup(f.ctx);
  const ev=request(), started=Date.now(); f.invoke("http.request",ev); const afterStart=Date.now();
  const out=response(ev); const original=out.response; f.invoke("http.response",out);
  assert.notEqual(out.response,original); assert.equal(await out.response.text(),"data: fictional\n\n");
  assert.equal(f.streams.length,1); f.streams[0].publish(metrics);
  const receipt=f.emitted[0]; assert.equal(receipt.name,"updated");
  assert.deepEqual(receipt.payload,{sessionID:"s",model:"local/qwen",metrics:{...metrics,
    requestStartedAt:receipt.payload.metrics.requestStartedAt,observedAt:receipt.payload.metrics.observedAt}});
  assert.ok(receipt.payload.metrics.requestStartedAt>=started&&receipt.payload.metrics.requestStartedAt<=afterStart);
  assert.ok(receipt.payload.metrics.observedAt>=receipt.payload.metrics.requestStartedAt);
  f.streams[0].publish(metrics); assert.equal(f.emitted.length,1);
  await stop(); assert.deepEqual(f.calls,["register","hook:http.request","hook:retry","hook:http.response","dispose:http.response","dispose:retry","dispose:http.request","dispose:rpc"]);
});
test("overlapping same-session different Requests/out-of-order responses",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), a=request({variant:"low"}), b=request({variant:"high"});
  f.invoke("http.request",a); f.invoke("http.request",b);
  f.invoke("http.response",response(b)); f.invoke("http.response",response(a));
  assert.equal(f.streams.length,2); f.streams.forEach(s=>s.publish(metrics)); assert.equal(f.emitted.length,2); await stop();
});
test("retry invalidates old pending and preserves fresh exact request",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), a=request(), b=request();
  f.invoke("http.request",a); f.invoke("retry",{sessionID:"s",model:a.model,attempt:1});
  f.invoke("http.request",b); f.invoke("http.response",response(a)); assert.equal(f.streams.length,0);
  f.invoke("http.response",response(b)); assert.equal(f.streams.length,1); await stop();
});
test("retry suppresses old wrapped callbacks, leaves another session alone",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx);
  wrap(f,request({sessionID:"a"})); wrap(f,request({sessionID:"b"}));
  f.invoke("retry",{sessionID:"a",model:{providerID,id:modelID}});
  f.streams.forEach(s=>s.publish(metrics)); assert.equal(f.emitted.length,1); assert.equal(f.emitted[0].payload.sessionID,"b"); await stop();
});
test("nonmatching retry model never invalidates configured sample",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), ev=request();
  f.invoke("http.request",ev); f.invoke("retry",{sessionID:"s",model:{providerID,id:"different"}});
  f.invoke("http.response",response(ev)); assert.equal(f.streams.length,1); await stop();
});
test("abort before response and abort after wrapper both omit",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), a=new AbortController(), b=new AbortController();
  const ev=request({signal:a.signal}); f.invoke("http.request",ev); a.abort();
  f.invoke("http.response",response(ev)); assert.equal(f.streams.length,0);
  wrap(f,request({signal:b.signal})); b.abort(); f.streams[0].publish(metrics); assert.equal(f.emitted.length,0); await stop();
});
for (const [name,bad] of [
  ["empty native URL",{url:""}],["wrong URL",{url:"http://127.0.0.1:9999/v1/chat/completions"}],
  ["HTTP failure",{status:500}],["no stream body",{status:204,body:null}],["wrong content-type",{contentType:"application/json"}],
]) test("omit "+name+" and consume association",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), ev=request();
  f.invoke("http.request",ev); const out=response(ev,bad), original=out.response;
  f.invoke("http.response",out); f.invoke("http.response",response(ev));
  assert.equal(out.response,original); assert.equal(f.streams.length,0); await stop();
});
test("replacement object, duplicate response, variant mutation fail closed",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), ev=request(), other=request();
  f.invoke("http.request",ev);
  f.invoke("http.response",response(other)); assert.equal(f.streams.length,0);
  f.invoke("http.response",response(ev)); f.invoke("http.response",response(ev)); assert.equal(f.streams.length,1);
  const next=request(); f.invoke("http.request",next); next.model.variant="medium";
  f.invoke("http.response",response(next)); assert.equal(f.streams.length,1); await stop();
});
test("malformed events and retry getters do not throw",async()=>{
  const f=fixture(), stop=await plugin.setup(f.ctx), bad=new Proxy({},{get(){throw Error("no");}});
  for(const name of ["http.request","http.response","retry"]) assert.doesNotThrow(()=>f.invoke(name,bad));
  await stop();
});
test("optional observer throw before body locking preserves original",async()=>{
  const f=fixture({observerThrows:true}), stop=await plugin.setup(f.ctx);
  const ev=request(); f.invoke("http.request",ev); const out=response(ev), original=out.response;
  assert.doesNotThrow(()=>f.invoke("http.response",out)); assert.equal(out.response,original);
  assert.equal(await original.text(),"data: fictional\n\n"); await stop();
});
for(const emitError of ["sync","async"]) test("publication error "+emitError+" does not throw",async()=>{
  const f=fixture({emitError}), stop=await plugin.setup(f.ctx); wrap(f);
  assert.doesNotThrow(()=>f.streams[0].publish(metrics)); await new Promise(r=>setImmediate(r));
  await stop();
});
for (const [failure,cleanup] of [
  ["register",[]],["http.request",["rpc"]],["retry",["http.request","rpc"]],
  ["http.response",["retry","http.request","rpc"]],
]) test("partial setup failure "+failure+" cleans all acquired resources",async()=>{
  const f=fixture({failSetup:failure,failDispose:["rpc"]});
  await assert.rejects(plugin.setup(f.ctx),{message:failure});
  assert.deepEqual(f.calls.filter(x=>x.startsWith("dispose:")),cleanup.map(x=>"dispose:"+x));
});
test("cleanup exceptions do not bypass remaining disposals or permit new/late events", async()=>{
  const f=fixture({failDispose:["http.response","retry","rpc"]}), stop=await plugin.setup(f.ctx);
  wrap(f); const late=f.streams[0].publish;
  await assert.rejects(stop(),e=>e instanceof AggregateError&&e.errors.length===3);
  late(metrics); assert.equal(f.emitted.length,0);
  const ev=request(); f.handles.get("http.response")(response(ev));
  await assert.rejects(stop(),AggregateError);
  assert.deepEqual(f.calls.filter(x=>x.startsWith("dispose:")),["dispose:http.response","dispose:retry","dispose:http.request","dispose:rpc"]);
});
test("successful dispose is idempotent even with concurrent callers",async()=>{
  const f=fixture(),stop=await plugin.setup(f.ctx);
  await Promise.all([stop(),stop(),stop()]);
  assert.equal(f.calls.filter(x=>x.startsWith("dispose:")).length,4);
});
test("invalid endpoint/configurations fail before registration",async()=>{
  for(const options of [{endpoint:"https://127.0.0.1:123/v1/chat/completions"},{endpoint:"http://example.com:123/v1/chat/completions"},{endpoint:"x".repeat(2049)},{providerID:""},{modelID:""}]){
    const f=fixture({options}); assert.equal(await plugin.setup(f.ctx),undefined); assert.deepEqual(f.calls,[]);
  }
});
test("bounded publication tickets evict only oldest stale callback",async()=>{
  const f=fixture(),stop=await plugin.setup(f.ctx);
  for(let i=0;i<129;i++) wrap(f,request({sessionID:"s"+i}));
  assert.equal(f.streams.length,129);
  f.streams[0].publish(metrics); f.streams[128].publish(metrics); assert.equal(f.emitted.length,1); assert.equal(f.emitted[0].payload.sessionID,"s128"); await stop();
});

for (const observerThrows of [false,true]) test("early synchronous observer callback is omitted, throws="+observerThrows,async()=>{
  const f=fixture({observerPublishesEarly:true,observerThrows}),stop=await plugin.setup(f.ctx);
  wrap(f); assert.equal(f.emitted.length,0);
  if(!observerThrows) f.streams[0].publish(metrics);
  assert.equal(f.emitted.length,0); await stop();
});
