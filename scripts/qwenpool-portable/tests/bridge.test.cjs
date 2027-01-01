// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {makeLocalCaller,registerLocalCaller,CHANNEL,CONFIG}=require('../../../apps/desktop/resources/qwenpool-native/bridge.cjs');
const leaf=require('../../../apps/desktop/resources/qwenpool-native/qwenpool-leaf.cjs');
const fake='example-scoped-key-0001';
function packet(overrides={}) {
  let p={version:1,taskId:'fixture-1',base:'fixture',scope:'only synthetic input',goal:'Return an example.',contract:'Return text only.',deliver:'A short sentence.',acceptance:'Independent check.',stop:'Stop if blocked.',contextTokens:2048,maxOutputTokens:30,...overrides};
  p.inputEstimate=leaf.plan(p,undefined,true).measuredInputUnits;return p;
}
function setup(opts={}){
  const calls={read:0,run:0,confirm:[]};
  const enc={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString(),getSelectedStorageBackend:()=> 'gnome_libsecret'};
  const bridge=makeLocalCaller({safeStorage:enc,platform:'win32',clipboard:{readText(){calls.read++;return fake;}},
    confirm:async(kind,detail)=>{calls.confirm.push({kind,detail});return true;},
    runner:async(p,c,key)=>{calls.run++;assert.equal(c,CONFIG);assert.equal(key,fake);return {status:'candidate',content:'fixture result'};},...opts});
  const submit=bridge.submit;bridge.submit=(p,guard=()=>true)=>submit(p,guard);
  return {bridge,calls};
}
test('disabled by default, explicit native key import only, no credential returned',async()=>{
  const {bridge,calls}=setup();assert.equal((await bridge.submit(packet())).code,'unavailable');
  assert.equal(calls.read,0);assert.deepEqual(await bridge.configureFromClipboard(),{status:'enabled'});
  assert.equal(calls.read,1);assert.ok(bridge.status().enabled);assert.doesNotMatch(JSON.stringify(bridge.status()),/example-scoped/);
  assert.equal(calls.run,0);
});
test('one request, explicit confirmation and mandatory ledger reconcile even after storage reset',async()=>{
 const {bridge,calls}=setup();await bridge.configureFromClipboard();
 assert.equal((await bridge.submit(packet())).status,'candidate');assert.equal(calls.run,1);assert.ok(bridge.status().unresolved);
 assert.match(calls.confirm[1].detail,/Return an example/);assert.doesNotMatch(calls.confirm[1].detail,/example-scoped/);
 bridge.disable();assert.equal((await bridge.configureFromClipboard()).code,'unavailable');
 assert.equal((await bridge.acknowledge()).status,'acknowledged');assert.equal((await bridge.configureFromClipboard()).status,'enabled');
 assert.equal((await bridge.submit(packet())).status,'candidate');assert.equal(calls.run,2);
});
test('invalid packet and reflected key rejected before confirmation or dispatch',async()=>{
 const {bridge,calls}=setup();await bridge.configureFromClipboard();
 assert.equal((await bridge.submit({...packet(),url:'other'})).code,'invalid_or_unavailable');
 assert.equal((await bridge.submit(packet({goal:fake}))).code,'credential_in_packet');
 assert.equal(calls.run,0);assert.equal(calls.confirm.length,1);
});
test('unprotected Linux unavailable before clipboard read',async()=>{
 const {bridge,calls}=setup({platform:'linux',safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'basic_text'}});
 assert.equal((await bridge.configureFromClipboard()).code,'unavailable');assert.equal(calls.read,0);
});
test('manual denial, no clipboard access or dispatch',async()=>{
 const {bridge,calls}=setup({confirm:async()=>false});
 assert.equal((await bridge.configureFromClipboard()).code,'declined');assert.equal(calls.read,0);assert.equal(calls.run,0);
});
test('one active and transport failure remains latched; no retry',async()=>{
 let reject,started;const active=new Promise(r=>started=r);
 const {bridge}=setup({runner:()=>{started();return new Promise((_,r)=>reject=r);}});
 await bridge.configureFromClipboard();const pending=bridge.submit(packet());await active;
 assert.equal((await bridge.submit(packet())).code,'unavailable');
 reject(new Error('no response'));assert.deepEqual(await pending,{status:'error',code:'request_unconfirmed',admissionUnknown:true,retry:false});
 assert.equal((await bridge.submit(packet())).code,'unavailable');
});
test('close after confirmation prevents dispatch',async()=>{
 let bridge;let calls=0;
 ({bridge}=setup({confirm:async kind=>{if(kind==='submit')bridge.close();return true;},runner:async()=>{calls++;}}));
 await bridge.configureFromClipboard();assert.equal((await bridge.submit(packet())).code,'unavailable');assert.equal(calls,0);
});
function fakeIpc(bridge){
 let fn,removed;const url='app://bundled/qwenpool/local',frame={url,detached:false};
 const sender=Object.assign(new (require('node:events').EventEmitter)(),{mainFrame:frame,getURL:()=>url,isDestroyed:()=>false});
 const dispose=registerLocalCaller({ipcMain:{handle:(ch,f)=>{assert.equal(ch,CHANNEL);fn=f;},removeHandler:ch=>removed=ch},expectedContents:sender,expectedUrl:url,bridge});
 return {sender,frame,fn,dispose,removed:()=>removed};
}
test('only exact native window and main frame, exact current URL can submit; cleanup removes channel',async()=>{
 let requests=0;const {sender,frame,fn,dispose,removed}=fakeIpc({submit:()=>{requests++;return 'ok';}});
 assert.equal((await fn({sender,senderFrame:{url:frame.url}},packet())).code,'untrusted_sender');
 assert.equal((await fn({sender:{...sender},senderFrame:frame},packet())).code,'untrusted_sender');
 const old=frame.url;frame.url='app://other';assert.equal((await fn({sender,senderFrame:frame},packet())).code,'untrusted_sender');
 frame.url=old;assert.equal(await fn({sender,senderFrame:frame},packet()),'ok');assert.equal(requests,1);
 dispose();assert.equal(removed(),CHANNEL);assert.equal(sender.listenerCount('did-start-navigation'),0);
});
test('navigation during native review rejects even with identical URL and frame',async()=>{
 let finishReview,reviewing;const entered=new Promise(r=>reviewing=r);
 const {bridge,calls}=setup({confirm:async kind=>{if(kind==='submit'){reviewing();return new Promise(r=>finishReview=r);}return true;}});
 await bridge.configureFromClipboard();
 const {sender,frame,fn,dispose}=fakeIpc(bridge);
 const pending=fn({sender,senderFrame:frame},packet());await entered;
 sender.emit('did-start-navigation');finishReview(true);
 const result=await pending;assert.equal(result.code,'stale_frame');assert.equal(calls.run,0);assert.equal(bridge.status().unresolved,false);assert.equal((await fn({sender,senderFrame:frame},packet())).code,'untrusted_sender');dispose();
});
test('navigation during dispatch suppresses text and retains unresolved owner latch',async()=>{
 let finish,started;const entered=new Promise(r=>started=r);
 const {bridge}=setup({runner:()=>{started();return new Promise(r=>finish=r);}});
 await bridge.configureFromClipboard();const {sender,frame,fn,dispose}=fakeIpc(bridge);
 const pending=fn({sender,senderFrame:frame},packet());await entered;
 sender.emit('did-navigate-in-page');finish({status:'candidate',content:'must not leak'});
 const result=await pending;assert.equal(result.code,'stale_frame');assert.equal(result.admissionUnknown,true);assert.equal(Object.hasOwn(result,'content'),false);assert.ok(bridge.status().unresolved);dispose();
});
test('renderer-gone permanently invalidates guard and delayed result',async()=>{
 let finish,started;const entered=new Promise(r=>started=r);
 const {bridge}=setup({runner:()=>{started();return new Promise(r=>finish=r);}});
 await bridge.configureFromClipboard();const {sender,frame,fn,dispose}=fakeIpc(bridge);
 const pending=fn({sender,senderFrame:frame},packet());await entered;sender.emit('render-process-gone');
 finish({status:'candidate',content:'must not leak'});assert.equal((await pending).code,'stale_frame');
 assert.equal((await fn({sender,senderFrame:frame},packet())).code,'untrusted_sender');dispose();
});
test('without qualified exact review UI never registers a caller or opens a dialog',()=>{
 const {prepareNativeIntegration}=require('../../../apps/desktop/resources/qwenpool-native/native-wiring.cjs');
 assert.throws(()=>prepareNativeIntegration({electron:{},window:{webContents:{}},routeUrl:'app://bundled/qwenpool/local',isBundledFrontend:true}),/Qualified complete task review required/);
});

test('closed/restart sessions have no stored key, setup must be explicit again',async()=>{
 const {bridge}=setup();await bridge.configureFromClipboard();bridge.close();
 assert.equal((await bridge.configureFromClipboard()).code,'unavailable');
 const other=setup();assert.equal((await other.bridge.submit(packet())).code,'unavailable');
 assert.equal(other.calls.read,0);
});


test('native exact-review digest mismatch refuses dispatch and never uses message box for task text',async()=>{
  const {prepareNativeIntegration}=require('../../../apps/desktop/resources/qwenpool-native/native-wiring.cjs');
  const EventEmitter=require('node:events').EventEmitter;
  const url='app://bundled/qwenpool/local',frame={url,detached:false};
  const sender=Object.assign(new EventEmitter(),{mainFrame:frame,getURL:()=>url,isDestroyed:()=>false});
  const window=Object.assign(new EventEmitter(),{webContents:sender,isDestroyed:()=>false});
  let handle,dialogs=0,reviews=0;
  const electron={dialog:{showMessageBox:async()=>{dialogs++;return {response:1};}},
    clipboard:{readText:()=>fake},safeStorage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString(),getSelectedStorageBackend:()=> 'gnome_libsecret'},
    ipcMain:{handle:(ch,f)=>handle=f,removeHandler:()=>{}}};
  const native=prepareNativeIntegration({electron,window,routeUrl:url,isBundledFrontend:true,reviewExactPacket:async ({text,digest})=>{
    reviews++;assert.match(text,/Return an example/);assert.doesNotMatch(text,/example-scoped/);assert.match(digest,/^[0-9a-f]{64}$/);
    return 'different-digest';
  }});
  assert.equal((await native.importScopedKey()).status,'enabled');assert.equal(dialogs,1);
  const result=await handle({sender,senderFrame:frame},packet());
  assert.equal(result.code,'declined');assert.equal(reviews,1);assert.equal(dialogs,1);assert.equal(native.inspectNativeStatus().unresolved,false);native.dispose();
});

