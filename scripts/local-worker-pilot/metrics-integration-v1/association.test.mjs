import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequestAssociation } from "../../local-generation-association.mjs";

const endpoint = "http://127.0.0.1:9931/v1/chat/completions";
const EPOCH = 1_800_000_000_000;
const config = { endpoint, providerID: "local", modelID: "model", maxAgeMs: 100, maxPending: 8, maxClockSkewMs: 5 };
const request = (url = endpoint, init = {}) => new Request(url, { method: "POST", ...init });
// Fixture explicitly supplies exact URL metadata. This is not proof that
// the installed native OpenCode Response exposes its URL.
const response = (status = 200, type = "text/event-stream", url = endpoint) => {
  const res = new Response(null, { status, headers: { "content-type": type } });
  Object.defineProperty(res,"url",{value:url});
  return res;
};
const event = (req, patch = {}) => ({request:req,sessionID:"session",agent:"build",kind:"primary",model:{providerID:"local",id:"model",variant:"low"},...patch});
const result = (req, patch = {}) => event(req, {response:response(),...patch});
const variant = (v) => ({ model: { providerID:"local", id:"model", variant:v }});
function fixture(patch = {}) {
  let mono=0, epoch=EPOCH, epochReads=0;
  const tracker=createRequestAssociation({...config,monotonicNow:()=>mono,epochNow:()=>{epochReads++;return epoch;},...patch});
  return { tracker, at:(m,e=EPOCH+m)=>{mono=m;epoch=e;}, epochReads:()=>epochReads };
}
test("two same-session requests, reversed response order, exact epochs", () => {
  const {tracker:c,at}=fixture();
  const a=request(),b=request();
  c.start(event(a));at(10);c.start(event(b));
  at(20);assert.equal(c.finish(result(b)),EPOCH+10);
  at(35);assert.equal(c.finish(result(a)),EPOCH);
});
test("same configured model supports explicit different variants concurrently",()=>{
  const {tracker:c,at}=fixture();
  const a=request(),b=request(),d=request();
  assert.equal(c.start(event(a,variant("high"))),true);
  at(1);assert.equal(c.start(event(b,variant("low"))),true);
  at(2);assert.equal(c.start(event(d,variant(undefined))),true);
  at(3);assert.equal(c.finish(result(d,variant(undefined))),EPOCH+2);
  at(4);assert.equal(c.finish(result(a,variant("high"))),EPOCH);
  at(5);assert.equal(c.finish(result(b,variant("low"))),EPOCH+1);
});
test("variant mismatch including absent versus explicit no fallback",()=>{
  const {tracker:c}=fixture();
  for (const [first,second] of [["high","low"],["low",undefined],[undefined,"low"],["low",null]]) {
    const a=request();assert.equal(c.start(event(a,variant(first))),true);
    assert.equal(c.finish(result(a,variant(second))),null);
    assert.equal(c.finish(result(a,variant(first))),null);
  }
  for (const v of ["",null,{},false,"x".repeat(257)]) assert.equal(c.start(event(request(),variant(v))),false);
});
test("cancelled A late response cannot match B",()=>{
  const {tracker:c,at}=fixture();const a=request(),b=request();
  c.start(event(a));c.cancel(a);at(5);c.start(event(b));
  at(20);assert.equal(c.finish(result(a)),null);
  at(25);assert.equal(c.finish(result(b)),EPOCH+5);
});
test("retry/cancel event invalidates entire ambiguous session only",()=>{
  const {tracker:c,at}=fixture();const a=request(),b=request(),x=request();
  c.start(event(a));c.start(event(x,{sessionID:"other"}));
  assert.equal(c.invalidateSession("session"),true);
  at(8);c.start(event(b));at(10);
  assert.equal(c.finish(result(a)),null);
  assert.equal(c.finish(result(b)),EPOCH+8);
  assert.equal(c.finish(result(x,{sessionID:"other"})),EPOCH);
});
test("replaced/reconstructed exact-scope object never correlates",()=>{
  const {tracker:c,at}=fixture();const a=request(),b=request();
  c.start(event(a));at(4);assert.equal(c.finish(result(b)),null);
  assert.equal(c.start(event(b)),false);
});
test("duplicate registration poisons pending exact object",()=>{
  const {tracker:c}=fixture();const a=request();c.start(event(a));
  assert.equal(c.start(event(a)),false);assert.equal(c.finish(result(a)),null);
});
test("duplicate response/completed object reuse cannot emit again",()=>{
  const {tracker:c,at}=fixture();const a=request();c.start(event(a));at(2);
  assert.equal(c.finish(result(a)),EPOCH);assert.equal(c.finish(result(a)),null);
  assert.equal(c.start(event(a)),false);
});
test("unknown response then same-object request, invalid objects, unknown cancel",()=>{
  const {tracker:c}=fixture();const a=request();
  assert.equal(c.finish(result(a)),null);assert.equal(c.start(event(a)),false);
  assert.equal(c.start({request:{}}),false);assert.equal(c.finish({request:{}}),null);
  c.cancel(undefined);assert.equal(c.invalidateSession(""),false);
});
test("scope provider/model/kind/endpoint/method must match exactly",()=>{
  const {tracker:c}=fixture();
  for(const patch of [{model:{providerID:"other",id:"model",variant:"low"}},{model:{providerID:"local",id:"other",variant:"low"}},{kind:"title"},{agent:""},{sessionID:""}]) {
    assert.equal(c.start(event(request(),patch)),false);
  }
  assert.equal(c.start(event(request(endpoint+"/"))),false);
  assert.equal(c.start(event(request(endpoint,{method:"GET"}))),false);
});
test("mutated same-object scope consumes without matching",()=>{
  const {tracker:c}=fixture();
  for(const patch of [{sessionID:"other"},{agent:"other"},{kind:"generate"},variant("high")]){
    const a=request();c.start(event(a));assert.equal(c.finish(result(a,patch)),null);
    assert.equal(c.finish(result(a)),null);
  }
  const b=request();c.start(event(b));Object.defineProperty(b,"url",{value:endpoint+"/"});
  assert.equal(c.finish(result(b)),null);
});
test("abort before or after start is suppressed",()=>{
  const {tracker:c}=fixture();const ctrl=new AbortController(),a=request(endpoint,{signal:ctrl.signal});
  c.start(event(a));ctrl.abort();assert.equal(c.finish(result(a)),null);
  assert.equal(c.start(event(request(endpoint,{signal:ctrl.signal}))),false);
});
test("early synthetic short circuit, error/non-SSE response consumed",()=>{
  const {tracker:c,epochReads}=fixture();
  assert.equal(c.start(event(request(),{response:response()})),false);
  assert.equal(epochReads(),0);
  for(const res of [response(500),response(204),response(205),response(200,"application/json"),response(200,"text/event-stream",""),response(200,"text/event-stream",endpoint+"/"),new Response(null)]){
    const a=request();c.start(event(a));assert.equal(c.finish(result(a,{response:res})),null);
    assert.equal(c.finish(result(a)),null);
  }
});
test("global cap spans distinct sessions and variants, epoch not captured for rejected request",()=>{
  const {tracker:c,at,epochReads}=fixture({maxPending:1});
  const a=request(),b=request(),d=request();
  c.start(event(a));assert.equal(epochReads(),1);
  assert.equal(c.start(event(b,{sessionID:"other",...variant("high")})),false);
  assert.equal(epochReads(),1);
  at(101);assert.equal(c.start(event(d,variant("high"))),true);
  assert.equal(c.finish(result(a)),null);assert.equal(c.start(event(a)),false);
  assert.equal(c.start(event(b)),false);
  at(102);assert.equal(c.finish(result(d,variant("high"))),EPOCH+101);
});
test("expired pending object never resurrects",()=>{
  const {tracker:c,at}=fixture();const a=request();
  c.start(event(a));at(101);assert.equal(c.finish(result(a)),null);
  assert.equal(c.start(event(a)),false);
});
test("invalid/regressed monotonic clock disables and clears pending",()=>{
  const {tracker:c,at}=fixture();const a=request(),b=request();
  at(10);c.start(event(a));at(9);assert.equal(c.finish(result(a)),null);
  at(20);assert.equal(c.start(event(b)),false);
  const x=fixture();x.at(NaN);assert.equal(x.tracker.start(event(request())),false);
  const y=fixture({monotonicNow:()=>{throw new Error("clock");}});
  assert.equal(y.tracker.start(event(request())),false);
});
test("invalid epoch, backward/forward clock jump and cumulative drift discard",()=>{
  for(const epoch of [-1,NaN,Infinity,EPOCH+.5]) {
    const x=fixture();x.at(0,epoch);assert.equal(x.tracker.start(event(request())),false);
  }
  for(const jump of [-100,100]) {
    const {tracker:c,at}=fixture();const a=request();c.start(event(a));
    at(10,EPOCH+10+jump);assert.equal(c.finish(result(a)),null);
    at(11);assert.equal(c.start(event(request())),false);
  }
  const {tracker:c,at}=fixture();const a=request(),b=request();
  c.start(event(a));at(10,EPOCH+14);c.start(event(b));
  at(20,EPOCH+28);assert.equal(c.finish(result(a)),null); // cumulative skew beyond 5ms
  assert.equal(c.finish(result(b)),null);
});
test("small allowed wall skew leaves captured epoch unchanged (not derived)",()=>{
  const {tracker:c,at}=fixture();const a=request();
  at(10,EPOCH+12);assert.equal(c.start(event(a)),true);
  at(25,EPOCH+28);
  assert.equal(c.finish(result(a)),EPOCH+12);
});
test("no payloads, request headers, clones or non-content-type response header reads",()=>{
  const {tracker:c,at}=fixture();const a=request(),res=response();
  for(const obj of [a,res]) for(const key of ["body","clone","text","json","arrayBuffer","formData","blob","bytes"])
    Object.defineProperty(obj,key,{get(){throw new Error("private payload read");}});
  Object.defineProperty(a,"headers",{get(){throw new Error("request headers read");}});
  Object.defineProperty(res,"headers",{get(){return {get(key){assert.equal(key,"content-type");return "text/event-stream; charset=utf-8";}};}});
  assert.equal(c.start(event(a)),true);at(4);assert.equal(c.finish(result(a,{response:res})),EPOCH);
});
test("invalid hostile getters and revoked Proxy requests fail closed",()=>{
  const {tracker:c}=fixture(),x=Proxy.revocable(request(),{});x.revoke();
  for(const r of [x.proxy,Object.create(Request.prototype),new Proxy(request(),{getPrototypeOf(){throw new Error("trap");}})]){
    assert.doesNotThrow(()=>assert.equal(c.start(event(r)),false));
    assert.doesNotThrow(()=>assert.equal(c.finish(result(r)),null));
    assert.doesNotThrow(()=>c.cancel(r));
  }
  assert.equal(c.start({get request(){throw new Error("trap");}}),false);
  const a=request();c.start(event(a));
  const hostile = result(a); Object.defineProperty(hostile,"model",{get(){throw new Error("trap");}});
  assert.equal(c.finish(hostile),null);
});
test("malformed/oversized content-type and revoked response consumed",()=>{
  const {tracker:c}=fixture(),bad=Proxy.revocable(response(),{});bad.revoke();
  const long=response(200,"text/event-stream; x="+"x".repeat(300));
  const fake=response();Object.defineProperty(fake,"headers",{value:{get(){return {split(){throw new Error("coerce");}};}}});
  for(const res of [bad.proxy,long,fake]){
    const a=request();c.start(event(a));assert.equal(c.finish(result(a,{response:res})),null);
    assert.equal(c.finish(result(a)),null);
  }
});
test("clear on unload removes pending and tombstones prevent object reuse",()=>{
  const {tracker:c}=fixture(),a=request();c.start(event(a));c.clear();
  assert.equal(c.finish(result(a)),null);assert.equal(c.start(event(a)),false);
});
test("reject endpoint coercion, non-loopback, query, credentials and invalid capacity",()=>{
  let coerced=false;
  for(const patch of [{endpoint:{toString(){coerced=true;return endpoint;}}},
    {endpoint:endpoint+"a".repeat(2048)},{endpoint:"https://example.org/v1/chat/completions"},
    {endpoint:"http://a:b@127.0.0.1:9931/v1/chat/completions"},{endpoint:endpoint+"?secret=yes"},{endpoint:"http://localhost:9931/v1/chat/completions"},{endpoint:"http://127.0.0.1/v1/chat/completions"},{endpoint:"http://127.0.0.1:9931/v1/other"},{endpoint:"https://127.0.0.1:9931/v1/chat/completions"},
    {maxPending:0},{maxAgeMs:NaN},{maxClockSkewMs:Infinity}]){
    assert.throws(()=>createRequestAssociation({...config,...patch}));
  }
  assert.equal(coerced,false);
});
test("schema allows epoch zero, null remains unique omission sentinel",()=>{
  const {tracker:c,at}=fixture();const a=request();
  at(0,0);assert.equal(c.start(event(a)),true);
  at(1,1);assert.equal(c.finish(result(a)),0);
  assert.equal(c.finish(result(a)),null);
});
test("unchanged existing observer/RPC field contract and actual timestamps",()=>{
  // Emulates the existing numeric observer callback contract without reading
  // any native stream or implementing native timing parsing.
  const {tracker:c,at}=fixture();const a=request();at(10);c.start(event(a));
  at(20);const requestStartedAt=c.finish(result(a));assert.equal(requestStartedAt,EPOCH+10);
  const nativeMetrics=Object.freeze({
    decodeTokensPerSecond:47.3,decodeMs:3200,prefillTokensPerSecond:null,
    prefillMs:180,cachedTokens:0,promptTokens:123,apiOutputTokens:null,
  });
  const nativeBefore=JSON.stringify(nativeMetrics);
  at(100);const observedAt=EPOCH+100;
  const payload={sessionID:"session",model:"local/model",metrics:{...nativeMetrics,requestStartedAt,observedAt}};
  const expectedKeys=["decodeTokensPerSecond","decodeMs","prefillTokensPerSecond","prefillMs",
    "cachedTokens","promptTokens","apiOutputTokens","requestStartedAt","observedAt"];
  assert.deepEqual(Object.keys(payload).sort(),["metrics","model","sessionID"]);
  assert.deepEqual(Object.keys(payload.metrics).sort(),expectedKeys.sort());
  for(const key of Object.keys(nativeMetrics)) assert.equal(payload.metrics[key],nativeMetrics[key]);
  assert.equal(JSON.stringify(nativeMetrics),nativeBefore);
  assert.deepEqual(payload.metrics,{...nativeMetrics,requestStartedAt:EPOCH+10,observedAt:EPOCH+100});
  assert.ok(Number.isInteger(payload.metrics.requestStartedAt)&&payload.metrics.requestStartedAt>=0);
  assert.ok(Number.isInteger(payload.metrics.observedAt)&&payload.metrics.observedAt>=0);
});
