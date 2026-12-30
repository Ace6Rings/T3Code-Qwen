import test from 'node:test';import assert from 'node:assert/strict';import {auditLocalRequestShape} from './local-prompt-audit-core.mjs';
const data={model:'not-logged',messages:[{role:'system',content:'秘密'},{role:'user',content:'SECRET_JJ'},{role:'assistant',tool_calls:[{function:{name:'PRIVATE_TOOL'}}]},{role:'tool',content:'xyz'},{role:'UNTRUSTED_ROLE',content:'other'}],tools:[{type:'function',function:{name:'PRIVATE_TOOL',description:'secret'}}],api_key:'KEY'};
const body=JSON.stringify(data);
const request=(text=body,headers={})=>new Request('http://127.0.0.1:3456/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json',...headers},body:text});
test('fixed numeric shape, byte-exact original body untouched and no sensitive labels',async()=>{
 const original=request();const r=await auditLocalRequestShape(original);assert.equal(r.requestBytes,Buffer.byteLength(body));assert.equal(r.messageCount,5);assert.equal(r.roles.other.count,1);assert.equal(r.roles.system.serializedBytes,Buffer.byteLength(JSON.stringify(data.messages[0])));assert.equal(r.toolSchemaCount,1);assert.equal(r.toolSchemaSerializedBytes,Buffer.byteLength(JSON.stringify(data.tools)));const logged=JSON.stringify(r);for(const forbidden of ['SECRET_JJ','秘密','PRIVATE_TOOL','UNTRUSTED_ROLE','KEY','not-logged']) assert.ok(!logged.includes(forbidden));assert.equal(await original.text(),body);
});
test('reject malformed, non-JSON, mismatched length, excess body and missing arrays',async()=>{
 for(const r of [request('{bad'),request('{}'),request(body,{'content-type':'text/plain'}),request(body,{'content-length':'1'}),request(body,{'content-length':'99999999'}),request('x'.repeat(2*1024*1024+1))]) assert.equal(await auditLocalRequestShape(r),null);
});
