'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const MAX_PROMPT=1024*1024, MAX_RESPONSE=4*1024*1024;
const SWARM_PREFIX='Use the installed local-ai-orchestrator skill to plan and delegate scoped work to authorized available workers; preserve the current parent/provider, independently verify work, and never claim swarm access if no qualified workers are available.\n\n';
function localFolder(value) {
  if (typeof value !== 'string' || !/^[A-Za-z]:[\\/]/.test(value) || /[\0\r\n]/.test(value) || value.length>32767) throw Error('Only a local Windows workspace folder is supported.');
  return path.win32.normalize(value);
}
function threadId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(value)) throw Error('Invalid T3 thread ID.');
  return value;
}
function prompt(value, swarm=false) {
  if (typeof value!=='string' || !value.trim() || value.includes('\0')) throw Error('Write a non-empty prompt.');
  const message=(swarm===true?SWARM_PREFIX:'')+value;
  if (Buffer.byteLength(message,'utf8')>MAX_PROMPT) throw Error('Prompt exceeds the 1 MiB local bridge limit.');
  return message;
}
function parentChoice(value) {
  if(!value||typeof value!=='object'||typeof value.provider!=='string'||typeof value.model!=='string')throw Error('Select an observed T3 parent model.');
  const legal=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
  if(!legal.test(value.provider)||!legal.test(value.model)||/qwen|luna/i.test(value.model)||!/(?:gpt[-_.]?6[._-]?[23]|sol\b|astra\b|helium\b|glimmer\b)/i.test(value.model))throw Error('Select a known capable orchestrator in T3 Code.');
  return {provider:value.provider,model:value.model};
}
function eligibleParents(threads){const seen=new Map();for(const t of threads){try{const p=parentChoice(t);seen.set(p.provider+'\0'+p.model,p);}catch{}}return [...seen.values()];}
const TERMINAL=new Set(['idle','completed','interrupted','failed','cancelled','rolled_back']);
function canSend(info){return !!info&&!info.waiting&&!info.readOnly&&TERMINAL.has(info.status);}
function manifestParents(value){
  const current=value?.manifest?.currentModels?.codex;
  if(!Array.isArray(current))return [];
  return ['gpt-6.2-sol','gpt-6.3-astra'].filter(m=>current.includes(m)).map(model=>({provider:'codex',model}));
}
async function currentParents(home=os.homedir(),env=process.env){
  const file=path.win32.join(bundle(home,env).t3home,'userdata','model-manifest.json');
  try{const fh=await fs.promises.open(file,'r');try{const stat=await fh.stat();if(!stat.isFile()||stat.size>1024*1024)return [];const data=Buffer.alloc(stat.size);const {bytesRead}=await fh.read(data,0,data.length,0);return manifestParents(JSON.parse(data.subarray(0,bytesRead).toString('utf8')));}finally{await fh.close();}}catch{return [];}
}
function command(op, project, id, text, swarm=false, parent=null) {
  const cwd=localFolder(project);
  switch(op) {
    case 'list': return {cwd,args:['thread','list','--project',cwd,'--json'],json:true};
    case 'show': return {cwd,args:['thread','show','--messages','12','--json',threadId(id)],json:true};
    case 'start': {const args=['thread','start','--json'];if(parent){const p=parentChoice(parent);args.push('--provider',p.provider,'--model',p.model);}else if(swarm){throw Error('Choose an orchestrator for a new swarm thread.');}args.push(cwd,'-');return {cwd,args,stdin:prompt(text,swarm),json:true};}
    case 'send': return {cwd,args:['thread','send','--json',threadId(id),'-'],stdin:prompt(text,swarm),json:true};
    case 'app': return {cwd,args:['app',cwd],json:false};
    default: throw Error('Unsupported T3 bridge operation.');
  }
}
function bundle(home=os.homedir(), env={}) {
  const user=localFolder(home);
  const local=localFolder(env.LOCALAPPDATA||path.win32.join(user,'AppData','Local'));
  const roaming=localFolder(env.APPDATA||path.win32.join(user,'AppData','Roaming'));
  const root=path.win32.join(local,'Programs','t3code-qwenpool');
  const t3home=path.win32.join(roaming,'T3 Code QwenPool','server');
  return {exe:path.win32.join(root,'T3 Code QwenPool.exe'),
    bin:path.win32.join(root,'resources','server.asar','apps','server','dist','bin.mjs'),
    asar:path.win32.join(root,'resources','server.asar'),
    cli:path.win32.join(t3home,'bin','t3.cmd'), t3home};
}
function safeEnv(source,b) {
  const env={};
  for(const name of ['SystemRoot','WINDIR','Path','PATHEXT','TEMP','TMP','USERPROFILE','HOMEDRIVE','HOMEPATH','LOCALAPPDATA','APPDATA','USERNAME','COMPUTERNAME','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','ProgramFiles','ProgramData']){
    const key=Object.keys(source).find(k=>k.toLowerCase()===name.toLowerCase());
    if(key!==undefined) env[name]=source[key];
  }
  return {...env,ELECTRON_RUN_AS_NODE:'1',T3CODE_DESKTOP_CLI_LAUNCHER:'1',T3CODE_HOME:b.t3home,T3CODE_CLI_PATH:b.cli};
}
function decodeResult(code,output,json) {
  if(code!==0) throw Error('T3 CLI exited with code '+(Number.isInteger(code)?code:'unknown')+'. Open T3 Code QwenPool from Start, check its status and click Refresh. Do not resend until the previous request is accounted for.');
  if(!json) return null;
  try{return JSON.parse(output);}catch{throw Error('T3 CLI did not return valid JSON. Refresh T3 Code before retrying.');}
}
function run(spec, options={}) {
  const b=options.bundle||bundle(os.homedir(),process.env);
  if(!options.spawn && process.platform!=='win32') return Promise.reject(Error('This pilot supports local Windows only.'));
  if(!options.spawn && (!fs.existsSync(b.exe)||!fs.existsSync(b.asar))) return Promise.reject(Error('T3 Code QwenPool (installed Windows edition) was not found. Install the matching T3 Code QwenPool build; the bridge never falls back to the legacy app.'));
  const spawnImpl=options.spawn||spawn;
  return new Promise((resolve,reject)=>{
    let child, timer, total=0, chunks=[], finished=false;
    const fail=message=>{
      if(finished) return;
      finished=true;clearTimeout(timer);
      if(child) try{child.kill();}catch{}
      reject(Error(message));
    };
    try{child=spawnImpl(b.exe,[b.bin,...spec.args],{cwd:spec.cwd,env:safeEnv(process.env,b),windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});}
    catch{return fail('Could not start the existing T3 Code CLI.');}
    timer=setTimeout(()=>fail('T3 CLI timed out. Any submitted work may continue in T3 Code; refresh rather than automatically resending.'),options.timeoutMs||30000);
    const receive=(chunk,isOut)=>{
      if(finished)return;
      total+=Buffer.byteLength(chunk);
      if(total>MAX_RESPONSE){return fail('T3 CLI response exceeded the 4 MiB bridge limit. Open T3 Code to view the full thread.');}
      if(isOut)chunks.push(Buffer.from(chunk));
    };
    child.stdout.on('data',c=>receive(c,true));
    child.stderr.on('data',c=>receive(c,false));
    child.on('error',()=>fail('Could not start the existing T3 Code CLI.'));
    child.stdin.on('error',()=>fail('Could not send prompt to the existing T3 CLI. Refresh rather than resending automatically.'));
    child.on('close',code=>{
      if(finished)return;
      finished=true;clearTimeout(timer);
      const output=Buffer.concat(chunks).toString('utf8');
      chunks=[];
      try{resolve(decodeResult(code,output,spec.json));}catch(err){reject(err);}
    });
    child.stdin.end(spec.stdin===undefined?undefined:Buffer.from(spec.stdin,'utf8'));
  });
}
function activeThreads(value){
  if(!Array.isArray(value))throw Error('Unexpected T3 thread list.');
  const all=value.filter(t=>t&&typeof t==='object'&&t.settled!==true&&!t.settledAt&&!t.archivedAt&&!t.movedTo&&!t.readOnly);
  return all.map(t=>({id:threadId(t.threadId),projectId:threadId(t.projectId),title:String(t.title||'Untitled').slice(0,240),status:String(t.status||'unknown').slice(0,80),
    provider:String(t.providerInstanceId||'').slice(0,120), model:String(t.model||'').slice(0,160), waiting:t.waitingForInput===true}));
}
function transcript(value,id,projectId){
  if(!value||typeof value!=='object'||!value.thread||value.thread.threadId!==threadId(id)||!Array.isArray(value.messages))throw Error('Unexpected T3 thread response.');
  const t=value.thread;
  const actualProject=threadId(t.projectId);
  if(projectId!==undefined&&actualProject!==threadId(projectId))throw Error('Unexpected T3 project identity.');
  return {id, projectId:actualProject, title:String(t.title||'Untitled').slice(0,240), status:String(t.status||'unknown').slice(0,80),
    provider:String(t.providerInstanceId||'').slice(0,120),model:String(t.model||'').slice(0,160),
    waiting:t.waitingForInput===true||!Number.isInteger(t.pendingRequestCount)||t.pendingRequestCount>0,
    readOnly:!!t.readOnly||!!t.movedTo||!!t.settledAt||!!t.archivedAt,
    messages:value.messages.map(m=>({role:['assistant','user','system'].includes(m?.role)?m.role:'unknown',text:typeof m?.text==='string'?m.text:''}))};
}
module.exports={MAX_PROMPT,MAX_RESPONSE,SWARM_PREFIX,localFolder,threadId,prompt,command,bundle,safeEnv,decodeResult,run,activeThreads,transcript,parentChoice,eligibleParents,canSend,manifestParents,currentParents};

