// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),path=require('node:path'),{pathToFileURL}=require('node:url'),fs=require('node:fs');
const {digestFor,validateReview,makeReviewSession}=require('../../../apps/desktop/resources/qwenpool-native/review/review-contract.cjs');
const {createExactReviewer,DECISION,OFFER}=require('../../../apps/desktop/resources/qwenpool-native/review/exact-review.cjs');
const text='Complete task: return literal example text.\n'+('scope and constraints\n'.repeat(70));
const digest=digestFor(text);
function fake(){
  const ipcMain=new EventEmitter();let child;
  class Window extends EventEmitter{
    constructor(options){super();child=this;this.options=options;this.dead=false;this.webContents=Object.assign(new EventEmitter(),{
      isDestroyed:()=>this.dead,getURL:()=>this.url||'',mainFrame:null,setWindowOpenHandler:fn=>this.open=fn,
      session:{setPermissionRequestHandler:fn=>this.permission=fn,setPermissionCheckHandler:fn=>this.check=fn,webRequest:{onBeforeRequest:fn=>this.network=fn}},
      send:(ch,value)=>{assert.equal(ch,OFFER);this.offer=value;},
    });}
    isDestroyed(){return this.dead;}
    destroy(){if(!this.dead){this.dead=true;this.emit('closed');}}
    show(){this.visible=true;}
    loadFile(file){this.url=pathToFileURL(file).href;this.webContents.mainFrame={url:this.url,detached:false};this.webContents.emit('did-start-navigation');this.webContents.emit('did-finish-load');return Promise.resolve();}
  }
  const parent=Object.assign(new EventEmitter(),{isDestroyed:()=>false});
  const review=createExactReviewer({BrowserWindow:Window,ipcMain,assetDir:path.join(__dirname,'../../../apps/desktop/resources/qwenpool-native/review'),timeoutMs:1000});
  const start=()=>review({window:parent,text,digest});
  const result=approved=>({nonce:child.offer.nonce,digest:child.offer.digest,epoch:child.offer.epoch,approved});
  const event=()=>({sender:child.webContents,senderFrame:child.webContents.mainFrame});
  return {ipcMain,parent,review,start,result,event,child:()=>child};
}
test('exact immutable text; oversize, mismatched digest and invisible controls refused',()=>{
  assert.equal(validateReview(text,digest).text,text);assert.ok(Object.isFrozen(validateReview(text,digest)));
  for(const bad of ['x'.repeat(8193),'bad\u202evalue','bad\rtext','bad\ud800','   '])assert.throws(()=>validateReview(bad,digestFor(bad)));
  assert.throws(()=>validateReview('different',digest));
});
test('one immutable offer, approval once, exact nonce digest epoch',()=>{
  const s=makeReviewSession({text,digest,nonce:'0'.repeat(48)});
  assert.equal(s.decide({}),null);const o=s.offer();assert.equal(o.text,text);assert.equal(s.offer(),null);
  assert.equal(s.decide({nonce:o.nonce,digest:'1'.repeat(64),epoch:o.epoch,approved:true}),null);
  assert.deepEqual(s.decide({nonce:o.nonce,digest,epoch:o.epoch,approved:true}),{digest});assert.equal(s.decide({nonce:o.nonce,digest,epoch:o.epoch,approved:true}),null);
});
test('native hardened options, exact content and one approved sender',async()=>{
 const f=fake(),pending=f.start(),c=f.child();
 assert.equal(c.offer.text,text);assert.equal(c.offer.digest,digest);assert.equal(c.options.modal,true);
 assert.equal(c.options.webPreferences.nodeIntegration,false);assert.equal(c.options.webPreferences.contextIsolation,true);
 assert.equal(c.options.webPreferences.sandbox,true);assert.equal(c.options.webPreferences.devTools,false);
 assert.deepEqual(c.open(),{action:'deny'});assert.equal(c.check(),false);
 c.network({url:'https://example.invalid/'},v=>assert.equal(v.cancel,true));c.network({url:c.url},v=>assert.equal(v.cancel,false));
 f.ipcMain.emit(DECISION,{sender:c.webContents,senderFrame:{url:c.url}},f.result(true));
 assert.equal(c.dead,false);f.ipcMain.emit(DECISION,f.event(),f.result(true));assert.equal(await pending,digest);
 assert.equal(f.ipcMain.listenerCount(DECISION),0);assert.ok(c.dead);
});
test('matching frame wrong digest defaults to deny; cancellation defaults to deny',async()=>{
 for(const mode of ['mismatch','cancel']){
   const f=fake(),pending=f.start(),r=f.result(false);if(mode==='mismatch'){r.approved=true;r.digest='0'.repeat(64);}
   f.ipcMain.emit(DECISION,f.event(),r);assert.equal(await pending,null);assert.equal(f.ipcMain.listenerCount(DECISION),0);
 }
});
test('same-url navigation, renderer-gone, parent close and child close invalidate',async()=>{
 for(const mode of ['reload','crash','parent-close','child-close']){
  const f=fake(),pending=f.start();const c=f.child();
  if(mode==='reload')c.webContents.emit('did-start-navigation');
  if(mode==='crash')c.webContents.emit('render-process-gone');
  if(mode==='parent-close')f.parent.emit('closed');
  if(mode==='child-close')c.destroy();
  assert.equal(await pending,null);assert.equal(f.ipcMain.listenerCount(DECISION),0);
 }
});
test('single review window and timeout deny; no later decision accepted',async()=>{
 const f=fake(),pending=f.start();assert.equal(await f.start(),null);assert.equal(await pending,null);assert.equal(f.ipcMain.listenerCount(DECISION),0);
});
test('R2 callback compatibility: exact digest returned only on approval; no global renderer API',async()=>{
 const f=fake(),pending=f.review({window:f.parent,text,digest});f.ipcMain.emit(DECISION,f.event(),f.result(true));assert.equal(await pending,digest);
 const preload=fs.readFileSync(path.join(path.join(__dirname,'../../../apps/desktop/resources/qwenpool-native/review'),'review-preload.cjs'),'utf8');
 assert.match(preload,/text\.textContent=current\.text/);assert.doesNotMatch(preload,/exposeInMainWorld|innerHTML|fetch\(|localStorage/);
 const html=fs.readFileSync(path.join(path.join(__dirname,'../../../apps/desktop/resources/qwenpool-native/review'),'review.html'),'utf8');assert.match(html,/connect-src 'none'/);assert.match(html,/script-src 'none'/);assert.match(html,/id="approve"[^>]+disabled/);
 assert.doesNotMatch(html,/<script|<a\s|<iframe|<webview/i);
});

