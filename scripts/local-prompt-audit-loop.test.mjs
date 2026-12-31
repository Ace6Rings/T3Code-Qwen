import test from 'node:test';import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {measureRepeatedReadTail,auditLocalRequestShape} from './local-prompt-audit-core.mjs';
const endpoint='http://127.0.0.1:3456/v1/chat/completions';
const make=(id,path='src/private.ts',content='private result',name='read')=>[{role:'assistant',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify({path})}}]},{role:'tool',tool_call_id:id,content}];
const repeated=(paths)=>paths.flatMap((p,i)=>make('id'+i,p));
const request=(messages)=>new Request(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages})});
test('exact 3 read repeats and periods 2/3',()=>{for(const [n,paths] of [[1,['a','a','a']],[2,['a','b','a','b','a','b']],[3,['a','b','c','a','b','c','a','b','c']]])assert.deepEqual(measureRepeatedReadTail(repeated(paths)),{period:n,repetitions:3,receiptCount:3*n});});
test('changed result, write, user barrier, multi-call, truncated, mismatched IDs or malformed args stop detection',()=>{const makeCase=()=>repeated(['a','a','a']);for(const modify of [m=>m.at(-1).content='different',m=>m.at(-2).tool_calls[0].function.name='edit',m=>m.splice(2,0,{role:'user',content:'repeat intentionally'}),m=>m.at(-2).tool_calls.push(m[0].tool_calls[0]),m=>m.at(-1).truncated=true,m=>m.at(-1).tool_call_id='wrong',m=>m.at(-2).tool_calls[0].function.arguments='{bad',m=>{m.at(-1).tool_call_id='id1';m.at(-2).tool_calls[0].id='id1';}]){const m=makeCase();modify(m);assert.equal(measureRepeatedReadTail(m).period,0);}});
test('trailing unknown and content arrays do not trigger',()=>{const m=repeated(['a','a','a']);assert.equal(measureRepeatedReadTail([...m,{role:'assistant',content:'thinking'}]).period,0);m.at(-1).content=[{type:'text',text:'private'}];assert.equal(measureRepeatedReadTail(m).period,0);});
test('opt-in numeric only, original body untouched',async()=>{const m=repeated(['secret','secret','secret']);const r=request(m),raw=await r.clone().text();const def=await auditLocalRequestShape(r);assert.ok(!('repeatedReadTail' in def));const opt=await auditLocalRequestShape(r,{loopAdvisory:true});assert.equal(opt.repeatedReadTail.period,1);for(const x of ['secret','private result','id0','read'])assert.ok(!JSON.stringify(opt).includes(x));assert.equal(await r.text(),raw);});
test('actual plugin setup and HTTP hook obey exact provider/model/endpoint, primary POST, explicit opt-in and cleanup',async()=>{
  // Mock only @opencode/plugin identity contract; no package install, actual network, or backend.
  const hooks=registerHooks({resolve(spec,ctx,next){return spec==='@opencode/plugin'?{url:'data:text/javascript,export const Plugin={define:x=>x}',shortCircuit:true}:next(spec,ctx);}});
  const plugin=(await import('./local-prompt-audit-plugin.mjs')).default;hooks.deregister();
  let capture,disposed=false,count=0,filter;
  const ctx={options:{enabled:true,providerID:'local-only',modelID:'swift',endpoint,loopAdvisory:true},session:{hook:async(name,fn,options)=>{assert.equal(name,'http.request');capture=fn;filter=options;return {dispose:async()=>{disposed=true}};}}};
  const cleanup=await plugin.setup(ctx);assert.deepEqual(filter,{providerID:'local-only'});
  const old=console.info,logs=[];console.info=x=>logs.push(x);
  try{const event={kind:'primary',model:{providerID:'local-only',id:'swift'},sessionID:'hidden-session',request:request(repeated(['a','a','a']))};for(const other of [{kind:'secondary'},{model:{providerID:'remote',id:'swift'}},{model:{providerID:'local-only',id:'other'}},{request:new Request('http://127.0.0.1:3457/v1/chat/completions',{method:'POST',body:'{}'})},{request:new Request(endpoint)}])await capture({...event,...other});assert.equal(logs.length,0);await capture(event);assert.equal(logs.length,1);const report=JSON.parse(logs[0].replace('[local prompt audit] ',''));assert.equal(report.repeatedReadTail.period,1);assert.ok(!logs[0].includes('hidden-session'));assert.equal(event.request.bodyUsed,false);
  }finally{console.info=old;await cleanup();}assert.equal(disposed,true);
  assert.equal(await plugin.setup({...ctx,options:{...ctx.options,endpoint:'https://other.invalid/v1/chat/completions'}}),undefined);
});
