'use strict';
// Optional, one-shot, data-only caller for the owner-approved local QwenPool
// coordinator canary. Never talks directly to an inference engine.
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const MODEL='qwenpool/swift-iq3';
const CAPS=Object.freeze({inputUnits:4096,outputTokens:192,contextTokens:65536});
const MAX_PACKET_BYTES=32*1024, MAX_CONFIG_BYTES=8192, MAX_RESPONSE_BYTES=256*1024, MAX_TIMEOUT_MS=740000;

class CallerError extends Error{
  constructor(code,message,admissionUnknown=false){
    super(message); this.name='CallerError'; this.code=code; this.admissionUnknown=admissionUnknown;
  }
}
function failure(code,msg,unknown=false){return new CallerError(code,msg,unknown);}
function object(x){return x!==null&&typeof x==='object'&&!Array.isArray(x);}
function exactKeys(x,required,optional=[]){
  if(!object(x)||required.some(k=>!Object.hasOwn(x,k))||Object.keys(x).some(k=>!required.includes(k)&&!optional.includes(k)))throw failure('invalid_input','Unexpected or missing fields.');
}
function integer(x,min,max){
  if(!Number.isSafeInteger(x)||x<min||x>max)throw failure('invalid_limit','A limit is outside the approved integer range.');
  return x;
}
function field(x,min,max){
  if(typeof x!=='string'||x.length<min||x.length>max||!x.trim()||x.includes('\0'))throw failure('invalid_packet','A required text field is empty or exceeds its limit.');
  return x;
}
function configPath(home=os.homedir()){return path.join(home,'.qwenpool','t3-caller','config.json');}
function validateConfig(config){
  exactKeys(config,['version','url','model','limits','timeoutMs']);
  if(config.version!==1||config.model!==MODEL)throw failure('unsupported_config','Only the qualified canary alias and configuration version are supported.');
  if(typeof config.url!=='string')throw failure('invalid_endpoint','The owner-configured loopback URL is required.');
  if(config.url!=='http://127.0.0.1:18769/v1/chat/completions')throw failure('invalid_endpoint','Use only the qualified fixed daily loopback coordinator URL; no alternate port, remote host, proxy, redirect, or direct inference endpoint.');
  const port=18769;
  exactKeys(config.limits,['inputUnits','outputTokens','contextTokens']);
  const limits={
    inputUnits:integer(config.limits.inputUnits,1,CAPS.inputUnits),
    outputTokens:integer(config.limits.outputTokens,1,CAPS.outputTokens),
    contextTokens:integer(config.limits.contextTokens,2,CAPS.contextTokens)
  };
  return {port,model:MODEL,limits,timeoutMs:integer(config.timeoutMs,1000,MAX_TIMEOUT_MS)};
}
function validatePacket(packet,estimateOnly=false){
  const fields=['version','taskId','base','scope','goal','contract','deliver','acceptance','stop','contextTokens','maxOutputTokens'];
  exactKeys(packet,estimateOnly?fields:[...fields,'inputEstimate'],estimateOnly?['inputEstimate']:[]);
  if(packet.version!==1||typeof packet.taskId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,74}$/.test(packet.taskId))throw failure('invalid_packet','Unsupported version or invalid task identifier.');
  const out={version:1,taskId:packet.taskId};
  for(const [key,max] of [['base',160],['scope',1200],['goal',2500],['contract',4096],['deliver',1000],['acceptance',1000],['stop',600]])out[key]=field(packet[key],1,max);
  out.contextTokens=integer(packet.contextTokens,2,CAPS.contextTokens);
  out.maxOutputTokens=integer(packet.maxOutputTokens,1,CAPS.outputTokens);
  if(Object.hasOwn(packet,'inputEstimate'))out.inputEstimate=integer(packet.inputEstimate,1,CAPS.inputUnits);
  return out;
}
function contentFor(p){
  return 'You are a bounded text-only QwenPool leaf. Return only the requested artifact or an honest blocker. Do not use tools, access files, delegate, contact services, or execute changes.\n'+
    'TASK '+p.taskId+' | base '+p.base+'\nScope: '+p.scope+'\nGoal: '+p.goal+'\nContract: '+p.contract+'\nDeliver: '+p.deliver+'\nAcceptance: '+p.acceptance+'\nStop: '+p.stop;
}
function estimateInput(messages){
  if(!Array.isArray(messages)||!messages.length)throw failure('invalid_packet','No text messages.');
  return 32+messages.reduce((sum,m)=>{
    if(!object(m)||m.role!=='user'||typeof m.content!=='string')throw failure('invalid_packet','Only one explicit user-text packet is supported.');
    return sum+Buffer.byteLength(m.content,'utf8')+16;
  },0);
}
function plan(packet,config,estimateOnly=false){
  const p=validatePacket(packet,estimateOnly);
  const messages=[{role:'user',content:contentFor(p)}];
  const measured=estimateInput(messages);
  if(measured>CAPS.inputUnits)throw failure('input_too_large','The conservative input unit budget exceeds the qualified canary limit.');
  if(estimateOnly)return {measuredInputUnits:measured,exactTokenizer:false,units:'UTF-8 bytes plus coordinator framing',maxInputUnits:CAPS.inputUnits};
  const c=validateConfig(config);
  if(p.inputEstimate<measured)throw failure('underestimated_input','Declared input estimate is below conservative local measurement.');
  if(p.inputEstimate>c.limits.inputUnits||p.maxOutputTokens>c.limits.outputTokens||p.contextTokens>c.limits.contextTokens||p.inputEstimate+p.maxOutputTokens>p.contextTokens)throw failure('limit_exceeded','The caller-selected input, output or context exceeds the verified operator-configured limits.');
  return {packet:p,config:c,measured,body:{model:c.model,messages,max_tokens:p.maxOutputTokens,stream:false}};
}
// Provisioned by the owner as a private process environment secret, not a user prompt or argv.
function approvedKey(env=process.env){
  const key=env.QWENPOOL_CALLER_API_KEY;
  if(typeof key!=='string'||! /^[\x21-\x7e]{16,512}$/.test(key))throw failure('credential_missing','Owner-provisioned scoped coordinator credential is missing or invalid.');
  return key;
}
function statusError(status){
  switch(status){
    case 401:return failure('authorization','Coordinator rejected the scoped credential or authorization changed before egress. Check owner records.',true);
    case 403:return failure('not_permitted','Coordinator disallowed the request. Check owner records before another submission.',true);
    case 429:return failure('busy','Coordinator is busy or admission was otherwise rejected. Check owner records; no automatic retry.',true);
    case 502:return failure('receipt_invalid','Coordinator could not qualify completion receipt; do not accept the work.',true);
    case 503:return failure('ambiguous','Coordinator reported an ambiguous/unavailable request; check its records before considering another job.',true);
    default:return failure('http_error','Coordinator returned an unsupported response. Check its records; no retry.',true);
  }
}
function parseReply(raw,ctx){
  let value;
  try{value=JSON.parse(raw);}catch{throw failure('invalid_reply','Coordinator reply was not valid JSON.',true);}
  if(!object(value)||value.model!==ctx.config.model||!Array.isArray(value.choices)||value.choices.length!==1)throw failure('invalid_reply','Coordinator did not return exactly one text completion.',true);
  const choice=value.choices[0],message=choice?.message,finish=choice?.finish_reason;
  if(!object(message)||message.role!=='assistant'||typeof message.content!=='string'||!message.content.trim()||Object.hasOwn(message,'tool_calls')||Object.hasOwn(message,'function_call')||!['stop','length'].includes(finish))throw failure('invalid_reply','Coordinator returned an unsupported or non-text completion.',true);
  const u=value.usage;
  if(!object(u)||![u.prompt_tokens,u.completion_tokens,u.total_tokens].every(n=>Number.isSafeInteger(n)&&n>0)||u.total_tokens!==u.prompt_tokens+u.completion_tokens)throw failure('invalid_usage','Coordinator usage must contain positive, consistent actual counts.',true);
  if(u.prompt_tokens>ctx.packet.inputEstimate||u.completion_tokens>ctx.packet.maxOutputTokens||u.total_tokens>ctx.packet.contextTokens)throw failure('usage_exceeded','Observed coordinator usage exceeded the caller cap; reject the result.',true);
  const usage={promptTokens:u.prompt_tokens,completionTokens:u.completion_tokens,totalTokens:u.total_tokens};
  return {taskId:ctx.packet.taskId,base:ctx.packet.base,requestedModel:ctx.config.model,
    status:finish==='length'?'incomplete':'candidate',content:message.content,finishReason:finish,
    measuredInputUnits:ctx.measured,declaredInputEstimate:ctx.packet.inputEstimate,usage,
    receipt:null,receiptStatus:'private_to_coordinator_not_exposed',requiresIndependentAcceptance:true,retry:false};
}
function once(ctx,key,opts={}){
  // Only internally-built plan is allowed; the caller supplies no socket URL, header or payload extras.
  const transport=opts.transport||http.request;
  const payload=Buffer.from(JSON.stringify(ctx.body),'utf8');
  return new Promise((resolve,reject)=>{
    let req,timer,complete=false;
    const fail=e=>{
      if(complete)return;
      complete=true;clearTimeout(timer);
      if(req)try{req.destroy();}catch{}
      reject(e instanceof CallerError?e:failure('transport_error','Coordinator transport failed; admission may be unknown. No retry.',true));
    };
    const finish=result=>{if(complete)return;complete=true;clearTimeout(timer);resolve(result);};
    timer=setTimeout(()=>fail(failure('timeout','Coordinator timed out; admission may be unknown. No retry.',true)),ctx.config.timeoutMs);
    try{
      req=transport({protocol:'http:',hostname:'127.0.0.1',port:ctx.config.port,path:'/v1/chat/completions',method:'POST',
        agent:false,headers:{'Content-Type':'application/json','Accept':'application/json','Content-Length':payload.length,Authorization:'Bearer '+key}},res=>{
        if(complete){res.destroy();return;}
        if(res.statusCode!==200){fail(statusError(res.statusCode));res.destroy();return;}
        const type=String(res.headers?.['content-type']||'').toLowerCase().split(';')[0].trim();
        if(type!=='application/json'){fail(failure('invalid_reply','Coordinator did not send JSON.',true));res.destroy();return;}
        const chunks=[];let total=0;
        res.on('data',chunk=>{
          if(complete)return;
          const bytes=Buffer.from(chunk);total+=bytes.length;
          if(total>MAX_RESPONSE_BYTES){fail(failure('response_too_large','Coordinator reply exceeded the local response cap.',true));res.destroy();return;}
          chunks.push(bytes);
        });
        res.on('error',()=>fail(failure('transport_error','Coordinator response failed; admission may be unknown. No retry.',true)));
        res.on('aborted',()=>fail(failure('transport_error','Coordinator response was interrupted; admission may be unknown. No retry.',true)));
        res.on('end',()=>{
          if(complete)return;
          try{const result=parseReply(Buffer.concat(chunks).toString('utf8'),ctx);if(result.content.includes(key))throw failure('credential_reflection','Coordinator returned the scoped credential. Do not accept this result.',true);finish(result);}catch(e){fail(e);}
        });
      });
      req.on('error',()=>fail(failure('transport_error','Coordinator transport failed; admission may be unknown. No retry.',true)));
      req.end(payload); // exactly one POST; no redirects or retry path.
    }catch(e){fail(e);}
  });
}
function run(packet,config,credential,opts={}){
  const ctx=plan(packet,config);
  const key=approvedKey({QWENPOOL_CALLER_API_KEY:credential});
  if(ctx.body.messages.some(m=>m.content.includes(key)))throw failure('credential_in_packet','Task packet contains the scoped coordinator credential. Remove it before dispatch.');
  return once(ctx,key,opts);
}
async function readOwnerConfig(){
  // Fixed owner path, no prompt/CLI influence over credential or config filename.
  const file=configPath();
  let fh;
  try{
    const initial=await fs.promises.lstat(file);
    if(!initial.isFile()||initial.isSymbolicLink()||initial.size>MAX_CONFIG_BYTES)throw Error();
    fh=await fs.promises.open(file,'r');
    const st=await fh.stat();
    if(!st.isFile()||st.size>MAX_CONFIG_BYTES||st.ino!==initial.ino||st.dev!==initial.dev)throw Error();
    if(process.platform!=='win32'&&(st.uid!==process.getuid()||(st.mode&0o077)!==0))throw Error();
    const b=Buffer.alloc(st.size), read=await fh.read(b,0,b.length,0);
    if(read.bytesRead!==st.size)throw Error();
    return JSON.parse(b.toString('utf8'));
  }catch{throw failure('config_missing','Owner-approved private caller configuration is missing or invalid. Do not infer an endpoint.');}
  finally{if(fh)await fh.close();}
}
async function readPacket(stream){
  const chunks=[];let n=0;
  for await(const chunk of stream){const b=Buffer.from(chunk);n+=b.length;if(n>MAX_PACKET_BYTES)throw failure('packet_too_large','Input exceeds the local packet cap.');chunks.push(b);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure('invalid_packet','Expected one JSON task packet on stdin.');}
}
function publicError(e){
  const known=e instanceof CallerError?e:failure('caller_error','Caller failed closed.');
  return {status:'error',code:known.code,message:known.message,admissionUnknown:known.admissionUnknown,retry:false};
}
async function main(args=process.argv.slice(2)){
  try{
    if(args.length>1||(args.length&&args[0]!=='--estimate-only'))throw failure('invalid_args','Use no arguments for one coordinator request or --estimate-only for a local estimate; provide JSON on stdin.');
    const packet=await readPacket(process.stdin);
    const result=args.length?plan(packet,undefined,true):await run(packet,await readOwnerConfig(),approvedKey());
    process.stdout.write(JSON.stringify(result)+'\n');
    if(result.status==='incomplete')process.exitCode=3;
  }catch(e){process.stdout.write(JSON.stringify(publicError(e))+'\n');process.exitCode=1;}
}
if(require.main===module)void main();
module.exports={MODEL,CAPS,MAX_RESPONSE_BYTES,configPath,validateConfig,validatePacket,contentFor,estimateInput,plan,approvedKey,parseReply,run,readPacket,publicError};




