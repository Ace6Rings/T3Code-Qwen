'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../qwenpool-daily-ui');
const Q=require('../qwenpool-leaf.cjs');
const syntheticKey='fixture_ONLY_not_a_real_key_12345';
const limits={inputUnits:4096,outputTokens:192,contextTokens:65536};
const packet={version:1,taskId:'unit-test',base:'abc123',scope:'Only explicit text.',goal:'Return a simple integer.',contract:'No tools.',deliver:'One integer.',acceptance:'Check independently.',stop:'Return blocker if unknown.',contextTokens:4096,maxOutputTokens:128,inputEstimate:1024};
function harness({trusted=true,remoteName,windows=true,initial,dialogChoices=[],numberAnswers=[],selection=JSON.stringify(packet),scheme='file',invoke,confirm,memento=new Map(),failPersist=false,showFail=false}={}){
  const commands=new Map(),dialogs=[],docs=[],secrets=new Map(),events=[];
  if(initial!==undefined)secrets.set(D.SECRET_ID,initial);
  let selected=selection;
  const range={isEmpty:false};
  const editor={selection:range,document:{uri:{scheme},getText(r){assert.equal(r,range,'Only explicit selection is read');events.push('selected');return selected;}}};
  const v={
    workspace:{isTrusted:trusted,openTextDocument:async d=>{docs.push(d);return d;}},
    env:{remoteName},
    window:{activeTextEditor:editor,
      showInformationMessage:async(...args)=>{dialogs.push(args[0]);if(args[1]?.modal){if(confirm)confirm(args[0],()=>{selected='changed';});return dialogChoices.length?dialogChoices.shift():args.at(-1);}return undefined;},
      showWarningMessage:async msg=>dialogs.push(msg),
      showErrorMessage:async msg=>dialogs.push(msg),
      showInputBox:async opts=>{events.push(opts);return numberAnswers.shift();},
      withProgress:async(_opts,fn)=>fn(),
      showTextDocument:async d=>{assert.equal(memento.get(D.MARKER_ID),true,'marker remains until response editor is shown');if(showFail)throw Error('display error');events.push('show-document');}},
    ProgressLocation:{Notification:1},
    commands:{registerCommand(id,fn){commands.set(id,fn);return {dispose(){}};}}
  };
  const ctx={subscriptions:[],globalState:{get:(id,def)=>memento.has(id)?memento.get(id):def,update:async(id,value)=>{if(failPersist)throw Error('disk unavailable');memento.set(id,value);}},secrets:{
    get:async id=>{events.push('secret:get');return secrets.get(id);},
    store:async(id,value)=>{events.push('secret:store');secrets.set(id,value);},
    delete:async id=>{events.push('secret:delete');secrets.delete(id);}
  }};
  const calls=[];
  D.register(v,ctx,{isWindows:()=>windows,invoke:async(...args)=>{
    calls.push(args);
    if(invoke)return invoke(...args);
    return {status:'candidate',content:'fixture result',receipt:null,requiresIndependentAcceptance:true};
  }});
  return {v,ctx,commands,dialogs,events,docs,secrets,calls,memento,run:id=>commands.get(id)()};
}
const stored=()=>JSON.stringify({version:1,key:syntheticKey,limits});
test('registration does not read secrets, submit, or access editor content',()=>{
  const h=harness({initial:stored()});assert.equal(h.commands.size,5);assert.deepEqual(h.events,[]);assert.equal(h.calls.length,0);
});
test('fixed daily endpoint and literal 192 maximum; no future 512 widening',()=>{
  const c=D.limitsConfig(limits);assert.equal(c.url,'http://127.0.0.1:18769/v1/chat/completions');
  assert.equal(c.model,'qwenpool/swift-iq3');
  for(const n of [193,512,0])assert.throws(()=>D.limitsConfig({...limits,outputTokens:n}));
  assert.throws(()=>Q.validateConfig({...c,url:'http://127.0.0.1:8764/v1/chat/completions'}));
});
test('configuration cancellation does not access secrets or call API',async()=>{
  const h=harness({dialogChoices:['Cancel']});await h.run(D.COMMANDS.configure);
  assert.equal(h.secrets.size,0);assert.equal(h.calls.length,0);assert.equal(h.events.length,0);
});
test('explicit configuration uses password input and one encrypted binding, never key in messages',async()=>{
  const h=harness({numberAnswers:['4096','192','65536',syntheticKey]});
  await h.run(D.COMMANDS.configure);
  assert.equal(h.events.filter(x=>x==='secret:store').length,1);
  const inputs=h.events.filter(x=>typeof x==='object');assert.equal(inputs.at(-1).password,true);
  const saved=JSON.parse(h.secrets.get(D.SECRET_ID));assert.equal(saved.key,syntheticKey);assert.deepEqual(saved.limits,limits);
  assert.ok(!JSON.stringify(h.dialogs).includes(syntheticKey));assert.equal(h.calls.length,0);
});
test('invalid wider cap rejected before requesting key or secret write',async()=>{
  const h=harness({numberAnswers:['4096','512','65536',syntheticKey]});
  await h.run(D.COMMANDS.configure);assert.equal(h.secrets.size,0);assert.equal(h.calls.length,0);
  assert.equal(h.events.filter(x=>typeof x==='object'&&x.password).length,0);
});
test('estimate uses only explicit selection and no secret/API',async()=>{
  const {inputEstimate,...without}=packet;
  const h=harness({selection:JSON.stringify(without)});await h.run(D.COMMANDS.estimate);
  assert.deepEqual(h.events,['selected']);assert.equal(h.calls.length,0);
  assert.ok(h.dialogs.some(x=>x.includes('conservative input units')));
});
test('remote, untrusted, non-Windows and absent/empty selections fail closed',async()=>{
  for(const opts of [{trusted:false},{remoteName:'ssh-remote'},{windows:false},{scheme:'vscode-remote'}]){
    const h=harness(opts);await h.run(D.COMMANDS.submit);assert.equal(h.calls.length,0);assert.ok(!h.events.includes('secret:get'));
  }
  const h=harness({initial:stored()});h.v.window.activeTextEditor.selection=undefined;
  await h.run(D.COMMANDS.submit);assert.equal(h.events.length,0);assert.equal(h.calls.length,0);
  const e=harness({initial:stored()});e.v.window.activeTextEditor.selection.isEmpty=true;await e.run(D.COMMANDS.submit);assert.equal(e.events.length,0);
});
test('submission requires existing approved record and valid budget',async()=>{
  const h=harness();await h.run(D.COMMANDS.submit);assert.equal(h.calls.length,0);
  const over=harness({initial:stored(),selection:JSON.stringify({...packet,maxOutputTokens:193})});
  await over.run(D.COMMANDS.submit);assert.equal(over.calls.length,0);assert.ok(!over.events.includes('secret:get'));
});
test('explicit denial prevents actual submission',async()=>{
  const h=harness({initial:stored(),dialogChoices:['Cancel']});await h.run(D.COMMANDS.submit);
  assert.equal(h.calls.length,0);assert.equal(h.docs.length,0);
});
test('one authorized selected packet only; freeze original before confirmation and no key in result/editor',async()=>{
  const h=harness({initial:stored(),confirm:(_text,mutate)=>mutate()});
  await h.run(D.COMMANDS.submit);
  assert.equal(h.calls.length,1);const [sent,config,key]=h.calls[0];
  assert.equal(sent.taskId,packet.taskId);assert.equal(sent.goal,packet.goal);assert.equal(config.url,D.URL);assert.equal(config.timeoutMs,740000);assert.equal(key,syntheticKey);
  assert.equal(h.events.filter(x=>x==='selected').length,1);
  assert.equal(h.docs.length,1);assert.ok(!h.docs[0].content.includes(syntheticKey));assert.ok(!JSON.stringify(h.dialogs).includes(syntheticKey));
});
test('parallel clicks cannot admit duplicate local submit',async()=>{
  let release;const h=harness({initial:stored(),invoke:()=>new Promise(r=>{release=r;})});
  const first=h.run(D.COMMANDS.submit);
  await new Promise(r=>setImmediate(r));
  await h.run(D.COMMANDS.submit);
  assert.equal(h.calls.length,1);release({status:'candidate',content:'ok'});await first;
});
test('ambiguous admission blocks repeat until explicit checked-record acknowledgment',async()=>{
  const h=harness({initial:stored(),invoke:async()=>{throw Error('unknown transport');}});
  await h.run(D.COMMANDS.submit);await h.run(D.COMMANDS.submit);
  assert.equal(h.calls.length,1);assert.ok(h.dialogs.some(x=>x.includes('uncertain')));
  await h.run(D.COMMANDS.acknowledge);
  assert.equal(h.calls.length,1);
  await h.run(D.COMMANDS.submit);assert.equal(h.calls.length,2);
});
test('credential reflection rejected before rendering any editor result',async()=>{
  const h=harness({initial:stored(),invoke:async()=>({content:syntheticKey})});
  await h.run(D.COMMANDS.submit);assert.equal(h.docs.length,0);
  assert.ok(!JSON.stringify(h.dialogs).includes(syntheticKey));
});
test('forget is explicit local deletion only; no server request',async()=>{
  const h=harness({initial:stored(),dialogChoices:['Cancel','Forget local credential']});
  await h.run(D.COMMANDS.forget);assert.ok(h.secrets.has(D.SECRET_ID));
  await h.run(D.COMMANDS.forget);assert.ok(!h.secrets.has(D.SECRET_ID));assert.equal(h.calls.length,0);
  assert.ok(h.dialogs.some(x=>x.includes('No server action')));
});

test('unresolved-admission marker survives extension restart until owner reconciliation',async()=>{
  const memento=new Map();
  const first=harness({initial:stored(),memento,invoke:async()=>{throw Error('ambiguous');}});
  await first.run(D.COMMANDS.submit);
  assert.equal(memento.get(D.MARKER_ID),true);
  assert.ok(!JSON.stringify([...memento]).includes(syntheticKey));
  const second=harness({initial:stored(),memento});
  await second.run(D.COMMANDS.submit);
  assert.equal(second.calls.length,0);
  await second.run(D.COMMANDS.acknowledge);
  assert.equal(memento.get(D.MARKER_ID),false);
  await second.run(D.COMMANDS.submit);
  assert.equal(second.calls.length,1);assert.equal(memento.get(D.MARKER_ID),false);
});
test('cannot submit without durable marker and one boolean is the only persisted admission data',async()=>{
  const h=harness({initial:stored(),failPersist:true});await h.run(D.COMMANDS.submit);
  assert.equal(h.calls.length,0);assert.ok(h.dialogs.some(x=>x.includes('Nothing was submitted')));
  let observed;
  const memento=new Map();
  const g=harness({initial:stored(),memento,invoke:async()=>{observed=memento.get(D.MARKER_ID);return {status:'candidate',content:'ok'};}});
  await g.run(D.COMMANDS.submit);assert.equal(observed,true);assert.deepEqual([...memento],[[D.MARKER_ID,false]]);
});


test('a qualified HTTP401 may follow receipt egress revocation: no new call without owner reconciliation',async()=>{
  const {EventEmitter}=require('node:events');
  const memento=new Map();
  const call=async(packet,config,key)=>Q.run(packet,config,key,{transport:(_options,cb)=>{
    const req=new EventEmitter();req.destroy=()=>{};req.end=()=>queueMicrotask(()=>{const res=new EventEmitter();res.statusCode=401;res.headers={};res.destroy=()=>{};cb(res);});return req;
  }});
  const h=harness({initial:stored(),memento,invoke:call});
  await h.run(D.COMMANDS.submit);assert.equal(memento.get(D.MARKER_ID),true);
  await h.run(D.COMMANDS.submit);assert.equal(h.calls.length,1);
  const next=harness({initial:stored(),memento,invoke:call});
  await next.run(D.COMMANDS.submit);assert.equal(next.calls.length,0);
});
test('failure to show returned result preserves persisted unresolved marker',async()=>{
  const memento=new Map();const h=harness({initial:stored(),memento,showFail:true});
  await h.run(D.COMMANDS.submit);assert.equal(memento.get(D.MARKER_ID),true);
  await h.run(D.COMMANDS.submit);assert.equal(h.calls.length,1);
});
