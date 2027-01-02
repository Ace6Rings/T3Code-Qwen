'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {Readable}=require('node:stream');
const Q=require('../qwenpool-leaf.cjs');
const syntheticKey='fixture_ONLY_not_a_real_key_12345';
const config={version:1,url:'http://127.0.0.1:18769/v1/chat/completions',model:Q.MODEL,
 limits:{inputUnits:4096,outputTokens:192,contextTokens:65536},timeoutMs:1000};
const packet={version:1,taskId:'fixture-1',base:'abc123',scope:'Only this synthetic pure function.',goal:'Explain a harmless arithmetic correction.',
 contract:'Return two numbers and no tool calls. 中文',deliver:'A two-line text result.',acceptance:'Both numbers independently verified by the parent.',
 stop:'If ambiguous, stop.',contextTokens:4096,maxOutputTokens:128,inputEstimate:1024};
const reply={model:Q.MODEL,choices:[{message:{role:'assistant',content:'candidate answer'},finish_reason:'stop'}],usage:{prompt_tokens:197,completion_tokens:23,total_tokens:220}};
function fixture({status=200,response=reply,type='application/json',raw,stall=false,abort=false,inspect=()=>{}}={}){
  let starts=0,destroys=0;
  return {get calls(){return starts;},get aborts(){return destroys;},
    transport:(opts,cb)=>{
      starts++;const req=new EventEmitter();
      req.destroy=()=>{destroys++;};
      req.end=payload=>{
        inspect(opts,JSON.parse(payload.toString('utf8')));
        if(stall)return;
        queueMicrotask(()=>{
          const res=new EventEmitter();res.statusCode=status;res.headers={'content-type':type};res.destroy=()=>{};
          cb(res);
          if(abort){res.emit('aborted');return;}
          res.emit('data',Buffer.from(raw===undefined?JSON.stringify(response):raw));
          res.emit('end');
        });
      };
      return req;
    }};
}
test('single exact owner configured loopback endpoint only',()=>{
  assert.equal(Q.validateConfig(config).port,18769);
  for(const url of ['http://127.0.0.1:8764/v1/chat/completions','http://localhost:18769/v1/chat/completions','http://127.0.0.2:18769/v1/chat/completions','https://127.0.0.1:18769/v1/chat/completions','http://127.0.0.1:18769/v1/chat/completions?x=y','http://localhost@127.0.0.1:18769/v1/chat/completions','http://127.0.0.1:18769/v1/models','http://127.0.0.1:0/v1/chat/completions','http://127.0.0.1:65536/v1/chat/completions','http://127.0.0.1:018769/v1/chat/completions','http://127.0.0.1:18769/v1/chat/completions#x','http://[::1]:18769/v1/chat/completions'])assert.throws(()=>Q.validateConfig({...config,url}));
  assert.throws(()=>Q.validateConfig({...config,model:'swift/qwen4-64k'}));
  assert.throws(()=>Q.validateConfig({...config,key:'not allowed'}));
});
test('config host limits capped to qualified canary; invalid types rejected',()=>{
  for(const [k,v] of [['inputUnits',4097],['outputTokens',193],['contextTokens',65537],['inputUnits',true],['outputTokens',0],['outputTokens',3.5]])assert.throws(()=>Q.validateConfig({...config,limits:{...config.limits,[k]:v}}));
  assert.throws(()=>Q.validateConfig({...config,timeoutMs:0}));
});
test('exact conservative coordinator estimate counts UTF-8 bytes and framing',()=>{
  const measured=Q.estimateInput([{role:'user',content:'中文'}]);assert.equal(measured,54);
  assert.throws(()=>Q.estimateInput([{role:'system',content:'x'}]));
  const {inputEstimate,...without}=packet;
  const est=Q.plan(without,undefined,true);assert.ok(est.measuredInputUnits>0);assert.equal(est.exactTokenizer,false);
});
test('packet fields must be scoped and explicit; no paths, tools or arbitrary extra fields',()=>{
  assert.throws(()=>Q.validatePacket({...packet,files:['C:\\private.txt']}));
  assert.throws(()=>Q.validatePacket({...packet,scope:''}));
  assert.throws(()=>Q.validatePacket({...packet,goal:'\0'}));
  assert.throws(()=>Q.validatePacket({...packet,taskId:'../x'}));
  assert.throws(()=>Q.validatePacket({...packet,maxOutputTokens:true}));
  assert.throws(()=>Q.validatePacket({...packet,model:'other'}));
});
test('declared estimate, caller context and host caps enforced before transport',()=>{
  assert.throws(()=>Q.plan({...packet,inputEstimate:1},config),/below conservative/);
  assert.throws(()=>Q.plan({...packet,contextTokens:1000},config),/exceeds/);
  assert.throws(()=>Q.plan(packet,{...config,limits:{...config.limits,inputUnits:512}}),/exceeds/);
  assert.throws(()=>Q.plan(packet,{...config,limits:{...config.limits,outputTokens:64}}),/exceeds/);
  assert.throws(()=>Q.plan(packet,{...config,limits:{...config.limits,contextTokens:1000}}),/exceeds/);
  assert.throws(()=>Q.plan({...packet,contract:'中'.repeat(2000)},config),/exceeds the qualified/);
});
test('secret is owner-injected only and unsafe header values refused',()=>{
  assert.equal(Q.approvedKey({QWENPOOL_CALLER_API_KEY:syntheticKey}),syntheticKey);
  for(const x of [undefined,'short','bad key with spaces','a'.repeat(20)+'\r\nAuthorization: foo'])assert.throws(()=>Q.approvedKey({QWENPOOL_CALLER_API_KEY:x}));
  const err=Q.publicError(Error(syntheticKey));assert.ok(!JSON.stringify(err).includes(syntheticKey));
});
test('one POST to the exact configured coordinator, key only in header; no implicit source, tools or context params',async()=>{
  const f=fixture({inspect:(o,b)=>{
    assert.equal(o.hostname,'127.0.0.1');assert.equal(o.port,18769);assert.equal(o.path,'/v1/chat/completions');assert.equal(o.method,'POST');assert.equal(o.agent,false);
    assert.equal(o.headers.Authorization,'Bearer '+syntheticKey);
    assert.deepEqual(Object.keys(b).sort(),['max_tokens','messages','model','stream']);
    assert.deepEqual(Object.keys(b.messages[0]).sort(),['content','role']);
    assert.equal(b.messages.length,1);assert.equal(b.messages[0].role,'user');
    assert.equal(b.model,Q.MODEL);assert.equal(b.max_tokens,128);assert.equal(b.stream,false);
    assert.ok(!JSON.stringify(b).includes(syntheticKey));
  }});
  const result=await Q.run(packet,config,syntheticKey,{transport:f.transport});
  assert.equal(f.calls,1);assert.equal(result.status,'candidate');assert.equal(result.content,'candidate answer');
  assert.equal(result.finishReason,'stop');assert.equal(result.usage.completionTokens,23);
  assert.equal(result.receipt,null);assert.equal(result.requiresIndependentAcceptance,true);assert.equal(result.retry,false);
});
test('length is incomplete, valid actual usage required',async()=>{
  const f=fixture({response:{...reply,choices:[{message:{role:'assistant',content:'partial'},finish_reason:'length'}]}});
  const result=await Q.run(packet,config,syntheticKey,{transport:f.transport});
  assert.equal(result.status,'incomplete');assert.equal(result.usage.completionTokens,23);assert.equal(result.requiresIndependentAcceptance,true);
});
test('usage contradictions, multiple completions, malformed and tool results fail closed',async()=>{
  for(const response of [
    {...reply,usage:{prompt_tokens:197,completion_tokens:129,total_tokens:326}},
    {...reply,usage:{prompt_tokens:1025,completion_tokens:3,total_tokens:1028}},
    {...reply,usage:{prompt_tokens:197,completion_tokens:23,total_tokens:0}},
    {...reply,choices:[...reply.choices,...reply.choices]},
    {choices:[{message:{role:'assistant',content:null},finish_reason:'stop'}]},
    {choices:[{message:{role:'assistant',content:'x',tool_calls:[]},finish_reason:'stop'}]},
    {choices:[{message:{role:'assistant',content:'x'},finish_reason:'tool_calls'}]}
  ]){
    const f=fixture({response});await assert.rejects(Q.run(packet,config,syntheticKey,{transport:f.transport}));assert.equal(f.calls,1);
  }
});
test('non-success dispositions never retry or show server body, redirects are refused',async()=>{
  for(const [status,code,unknown] of [[401,'authorization',true],[403,'not_permitted',true],[429,'busy',true],[502,'receipt_invalid',true],[503,'ambiguous',true],[302,'http_error',true]]){
    const f=fixture({status,raw:syntheticKey});
    try{await Q.run(packet,config,syntheticKey,{transport:f.transport});assert.fail('unexpected success');}catch(e){
      const err=Q.publicError(e);assert.equal(err.code,code);assert.equal(err.admissionUnknown,unknown);assert.equal(err.retry,false);assert.ok(!JSON.stringify(err).includes(syntheticKey));
    }
    assert.equal(f.calls,1);
  }
});
test('malformed JSON, wrong MIME, aborted response and oversized body fail closed',async()=>{
  for(const opts of [{raw:'not json'},{type:'text/html'},{abort:true},{raw:'x'.repeat(Q.MAX_RESPONSE_BYTES+1)}]){
    const f=fixture(opts);await assert.rejects(Q.run(packet,config,syntheticKey,{transport:f.transport}));assert.equal(f.calls,1);
  }
});
test('wall timeout aborts local connection and does not replay',async()=>{
  const f=fixture({stall:true});await assert.rejects(Q.run(packet,config,syntheticKey,{transport:f.transport}),/timed out/);assert.equal(f.calls,1);assert.equal(f.aborts,1);
});
test('no implicit credential or endpoint on malformed packet/config',()=>{
  const f=fixture();assert.throws(()=>Q.run({...packet,inputEstimate:1},config,syntheticKey,{transport:f.transport}));
  assert.throws(()=>Q.run(packet,{...config,url:'https://example.com'},syntheticKey,{transport:f.transport}));
  assert.throws(()=>Q.run(packet,config,undefined,{transport:f.transport}));assert.equal(f.calls,0);
});
test('stdin only, cap and JSON validation',async()=>{
  assert.deepEqual(await Q.readPacket(Readable.from([JSON.stringify(packet)])),packet);
  await assert.rejects(Q.readPacket(Readable.from(['x'.repeat(32769)])),/exceeds/);
  await assert.rejects(Q.readPacket(Readable.from(['garbage'])),/JSON/);
});

test('credential cannot enter packet or be reflected back through result',async()=>{
  const f=fixture();
  assert.throws(()=>Q.run({...packet,goal:'oops '+syntheticKey},config,syntheticKey,{transport:f.transport}),/Task packet contains/);
  assert.equal(f.calls,0);
  const g=fixture({response:{...reply,choices:[{message:{role:'assistant',content:'reflected '+syntheticKey},finish_reason:'stop'}]}});
  try{await Q.run(packet,config,syntheticKey,{transport:g.transport});assert.fail('unexpected success');}catch(e){
    assert.equal(Q.publicError(e).code,'credential_reflection');
    assert.ok(!JSON.stringify(Q.publicError(e)).includes(syntheticKey));
  }
  assert.equal(g.calls,1);
});



test('strict daily success requires exact alias, positive actual usage and nonblank no-function assistant text',async()=>{
  for(const bad of [
    {...reply,model:'another-model'}, {...reply,model:undefined}, {...reply,usage:undefined},
    {...reply,usage:{prompt_tokens:0,completion_tokens:23,total_tokens:23}},
    {...reply,usage:{prompt_tokens:22,completion_tokens:0,total_tokens:22}},
    {...reply,choices:[{message:{role:'assistant',content:'  '},finish_reason:'stop'}]},
    {...reply,choices:[{message:{role:'assistant',content:'text',function_call:null},finish_reason:'stop'}]},
    {...reply,choices:[{message:{role:'assistant',content:'text',tool_calls:null},finish_reason:'stop'}]}
  ]){
    const f=fixture({response:bad});await assert.rejects(Q.run(packet,config,syntheticKey,{transport:f.transport}));assert.equal(f.calls,1);
  }
  assert.equal(Q.validateConfig({...config,timeoutMs:740000}).timeoutMs,740000);
  assert.throws(()=>Q.validateConfig({...config,timeoutMs:740001}));
});

