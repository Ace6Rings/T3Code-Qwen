'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const B=require('../bridge');
const cwd='C:\\Users\\JJ\\Project with spaces';
test('local Windows paths only',()=>{
  assert.equal(B.localFolder(cwd),cwd);
  for(const p of ['-foo','https://foo','\\\\remote\\repo','C:relative','C:\\foo\0x','C:\\foo\nx'])assert.throws(()=>B.localFolder(p));
});
test('thread IDs cannot become flags or arbitrary arguments',()=>{
  for(const x of ['--fresh','../../other','a\nb','a;echo','a b',''])assert.throws(()=>B.threadId(x));
  assert.equal(B.threadId('thread:import:abc-42'),'thread:import:abc-42');
});
test('multiline prompt and shell-like text use stdin, never argument interpolation',()=>{
  const text='look at this\n--fresh && something ; $hello %PATH% ^ ';
  const c=B.command('send',cwd,'abc-123',text);
  assert.deepEqual(c.args,['thread','send','--json','abc-123','-']);
  assert.equal(c.stdin,text);
  assert.ok(!c.args.includes(text));
});
test('new thread uses registered project and default configured model',()=>{
  const c=B.command('start',cwd,null,'hello');
  assert.deepEqual(c.args,['thread','start','--json',cwd,'-']);
  assert.equal(c.stdin,'hello');
});
test('new swarm thread mandates explicit known parent and existing provider',()=>{
  assert.throws(()=>B.command('start',cwd,null,'hello',true));
  const p={provider:'codex',model:'gpt-6.2-sol'};
  const c=B.command('start',cwd,null,'hello',true,p);
  assert.deepEqual(c.args,['thread','start','--json','--provider','codex','--model','gpt-6.2-sol',cwd,'-']);
  assert.equal(c.stdin,B.SWARM_PREFIX+'hello');
  for(const model of ['qwen4','swift/qwen4','gpt-6-luna','-gpt-6.2','gpt-6.2;evil'])assert.throws(()=>B.parentChoice({provider:'codex',model}));
  assert.deepEqual(B.eligibleParents([p,p,{provider:'x',model:'qwen'}]),[p]);
});
test('read-only and open commands are bounded',()=>{
  assert.deepEqual(B.command('list',cwd).args,['thread','list','--project',cwd,'--json']);
  assert.deepEqual(B.command('show',cwd,'id').args,['thread','show','--messages','12','--json','id']);
  assert.deepEqual(B.command('app',cwd).args,['app',cwd]);
  assert.throws(()=>B.command('shell',cwd));
});
test('empty, null and oversized prompts refused',()=>{
  for(const p of [null,'   ','x\0y','x'.repeat(B.MAX_PROMPT+1)])assert.throws(()=>B.prompt(p));
});
test('inherited API keys, proxy, remote T3 home and executable overrides stripped',()=>{
  const bundle=B.bundle('C:\\Users\\JJ');
  const env=B.safeEnv({PATH:'safe',SystemRoot:'C:\\Windows',OPENAI_API_KEY:'not passed',HTTP_PROXY:'not passed',T3CODE_HOME:'bad',NODE_OPTIONS:'bad',ELECTRON_RUN_AS_NODE:'bad'},bundle);
  assert.equal(env.Path,'safe');assert.equal(env.T3CODE_HOME,'C:\\Users\\JJ\\AppData\\Roaming\\T3 Code QwenPool\\server');
  assert.equal(env.ELECTRON_RUN_AS_NODE,'1');
  for(const k of ['OPENAI_API_KEY','HTTP_PROXY','NODE_OPTIONS'])assert.equal(env[k],undefined);
});
test('only active, local writable root threads listed',()=>{
  const t={threadId:'abc',projectId:'project',title:'<b>untrusted</b>',providerInstanceId:'codex',model:'gpt-6.2-sol',status:'idle'};
  const result=B.activeThreads([t,{...t,threadId:'gone',settled:true},{...t,threadId:'archive',archivedAt:'date'},{...t,threadId:'readonly',readOnly:true},{...t,threadId:'remote',movedTo:{}}]);
  assert.deepEqual(result.map(x=>x.id),['abc']);
  assert.equal(result[0].title,t.title);
  assert.throws(()=>B.activeThreads({}));
});
test('transcript validates exact thread identity, pending questions and read-only state',()=>{
  const data={thread:{threadId:'id',projectId:'project',status:'idle',pendingRequestCount:0},messages:[{role:'assistant',text:'<script>x</script>'}]};
  const v=B.transcript(data,'id');assert.equal(v.waiting,false);assert.equal(v.messages[0].text,'<script>x</script>');
  assert.throws(()=>B.transcript(data,'other'));assert.throws(()=>B.transcript(data,'id','different'));assert.equal(B.transcript(data,'id','project').projectId,'project');
  assert.equal(B.transcript({...data,thread:{...data.thread,pendingRequestCount:1}},'id').waiting,true);
  assert.equal(B.transcript({...data,thread:{threadId:'id',projectId:'project'}},'id').waiting,true);
});
test('exit failures and unexpected JSON fail closed',()=>{
  assert.throws(()=>B.decodeResult(2,'private output',true),/code 2/);
  assert.throws(()=>B.decodeResult(0,'not json',true),/valid JSON/);
  assert.deepEqual(B.decodeResult(0,'{"ok":true}',true),{ok:true});
  assert.equal(B.decodeResult(0,'hello',false),null);
});
function fakeSpawn({code=0,output='{"threadId":"id"}',stderr='',delay=0,assertInvocation=()=>{}}={}){
 return (exe,args,opts)=>{
  assertInvocation(exe,args,opts);
  const child=new EventEmitter();
  child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();
  const received=[];child.stdin.on('data',b=>received.push(b));
  child.kill=()=>{child.killed=true;};
  child.stdin.on('end',()=>setTimeout(()=>{
     if(child.killed)return;
     child.stdout.write(output);if(stderr)child.stderr.write(stderr);
     child.emit('close',code);
  },delay));
  child.received=received;
  return child;
 };
}
test('runner invokes only existing bundled executable with shell false and stdin',async()=>{
  const bundle=B.bundle('C:\\Users\\JJ');
  const spec=B.command('send',cwd,'id','user prompt');
  const r=await B.run(spec,{bundle,spawn:fakeSpawn({assertInvocation:(exe,args,opts)=>{
    assert.equal(exe,bundle.exe);assert.deepEqual(args,[bundle.bin,...spec.args]);
    assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);assert.equal(opts.cwd,cwd);
    assert.deepEqual(opts.stdio,['pipe','pipe','pipe']);assert.equal(opts.env.T3CODE_HOME,bundle.t3home);
  }})});
  assert.equal(r.threadId,'id');
});
test('runner times out without automatic retry',async()=>{
  let starts=0;
  await assert.rejects(B.run(B.command('list',cwd),{bundle:B.bundle('C:\\Users\\JJ'),timeoutMs:5,spawn:fakeSpawn({delay:20,assertInvocation:()=>starts++})}),/timed out/);
  assert.equal(starts,1);
});
test('oversized stdout+stderr capped without showing raw data',async()=>{
  const opts={bundle:B.bundle('C:\\Users\\JJ'),spawn:fakeSpawn({output:'x'.repeat(B.MAX_RESPONSE+1)})};
  await assert.rejects(B.run(B.command('list',cwd),opts),/4 MiB/);
});
test('nonzero exit and spawn errors give actionable safe message',async()=>{
  const spec=B.command('list',cwd),bundle=B.bundle('C:\\Users\\JJ');
  await assert.rejects(B.run(spec,{bundle,spawn:fakeSpawn({code:1,stderr:'unexpected sensitive text'})}),/code 1/);
  await assert.rejects(B.run(spec,{bundle,spawn:()=>{throw Error('internal');}}),/Could not start/);
});

test('terminal states resume only with complete non-pending data',()=>{
  for(const status of ['idle','completed','interrupted','failed','cancelled','rolled_back'])assert.equal(B.canSend({status,waiting:false,readOnly:false}),true);
  for(const status of ['running','queued','waiting','starting','preparing','unknown'])assert.equal(B.canSend({status,waiting:false,readOnly:false}),false);
  assert.equal(B.canSend({status:'completed',waiting:true}),false);
  assert.equal(B.canSend({status:'completed',readOnly:true}),false);
});
test('known Codex parents must appear in the current local manifest',()=>{
  assert.deepEqual(B.manifestParents({manifest:{currentModels:{codex:['gpt-6.2-sol','qwen','gpt-6.3-astra']}}}),[{provider:'codex',model:'gpt-6.2-sol'},{provider:'codex',model:'gpt-6.3-astra'}]);
  assert.deepEqual(B.manifestParents({manifest:{currentModels:{codex:'gpt-6.2-sol'}}}),[]);
  assert.deepEqual(B.manifestParents({manifest:{currentModels:{codex:['qwen']}}}),[]);
});


test('installed QwenPool path and data identity share one bundle, not legacy T3',()=>{
 const b=B.bundle('C:\\Users\\JJ');
 assert.equal(b.exe,'C:\\Users\\JJ\\AppData\\Local\\Programs\\t3code-qwenpool\\T3 Code QwenPool.exe');
 assert.equal(b.t3home,'C:\\Users\\JJ\\AppData\\Roaming\\T3 Code QwenPool\\server');
 assert.equal(b.cli,b.t3home+'\\bin\\t3.cmd');
 assert.equal(b.asar,'C:\\Users\\JJ\\AppData\\Local\\Programs\\t3code-qwenpool\\resources\\server.asar');
 const alt=B.bundle('C:\\Users\\JJ',{LOCALAPPDATA:'D:\\Local',APPDATA:'D:\\Roaming',T3CODE_HOME:'C:\\legacy'});
 assert.equal(alt.exe,'D:\\Local\\Programs\\t3code-qwenpool\\T3 Code QwenPool.exe');
 assert.equal(alt.t3home,'D:\\Roaming\\T3 Code QwenPool\\server');
 assert.throws(()=>B.bundle('C:\\Users\\JJ',{APPDATA:'\\\\server\\share'}));
});
