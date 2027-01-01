// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {randomBytes}=require('node:crypto');
const {makeReviewSession}=require('./review-contract.cjs');
const OFFER='qwenpool-exact-review:offer-v1',DECISION='qwenpool-exact-review:decision-v1';
// Only main-process callers may create this callback. No renderer API.
function createExactReviewer({BrowserWindow,ipcMain,assetDir=__dirname,timeoutMs=120000}){
  const html=path.resolve(assetDir,'review.html'),preload=path.resolve(assetDir,'review-preload.cjs');
  const url=pathToFileURL(html).href;
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000)throw Error('Invalid review timeout');
  let inFlight=false;
  return async function reviewExactPacket({window:parent,text,digest}){
    if(inFlight||!parent||parent.isDestroyed())return null;
    let session;
    const nonce=randomBytes(24).toString('hex');
    try{session=makeReviewSession({text,digest,nonce});}catch{return null;}
    inFlight=true;
    return new Promise(resolve=>{
      let child,contents,timer,frame=null,done=false,starts=0,decisionRegistered=false;
      const finish=value=>{
        if(done)return;done=true;session.invalidate();clearTimeout(timer);
        if(decisionRegistered)ipcMain.removeListener(DECISION,decision);
        try{parent.removeListener('closed',parentClosed);}catch{}
        try{if(child&&!child.isDestroyed())child.destroy();}catch{}
        frame=null;contents=null;child=null;inFlight=false;resolve(value);
      };
      const parentClosed=()=>finish(null);
      const current=(e)=>{
        try{return !done&&starts===1&&frame&&e?.sender===contents&&e.senderFrame===frame&&
          !contents.isDestroyed()&&!frame.detached&&contents.mainFrame===frame&&frame.url===url&&contents.getURL()===url&&!parent.isDestroyed();}
        catch{return false;}
      };
      const decision=(event,value)=>{
        if(!current(event))return;
        const result=session.decide(value);
        if(result)finish(result.digest);else finish(null);
      };
      const denyNavigation=e=>{try{e.preventDefault();}catch{}finish(null);};
      try{
        child=new BrowserWindow({parent,modal:true,show:false,title:'Review local QwenPool task',width:780,height:700,minWidth:380,minHeight:440,
          webPreferences:{preload,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,
            webviewTag:false,devTools:false,spellcheck:false,partition:'qp-review-'+nonce}});
        contents=child.webContents;
        contents.setWindowOpenHandler(()=>({action:'deny'}));
        contents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
        contents.session.setPermissionCheckHandler(()=>false);
        contents.session.webRequest.onBeforeRequest((request,callback)=>callback({cancel:request.url!==url}));
        contents.on('will-navigate',denyNavigation);contents.on('will-frame-navigate',denyNavigation);contents.on('will-redirect',denyNavigation);
        contents.on('will-attach-webview',denyNavigation);
        contents.on('did-start-navigation',()=>{if(++starts!==1)finish(null);});
        contents.on('did-navigate-in-page',()=>finish(null));
        contents.on('render-process-gone',()=>finish(null));contents.on('destroyed',()=>finish(null));contents.on('did-fail-load',()=>finish(null));
        child.on('closed',()=>finish(null));parent.once('closed',parentClosed);
        ipcMain.on(DECISION,decision);decisionRegistered=true;
        contents.on('did-finish-load',()=>{
          if(done)return;
          try{
            if(starts!==1||contents.getURL()!==url||contents.mainFrame.url!==url||parent.isDestroyed())return finish(null);
            frame=contents.mainFrame;
            const offer=session.offer();if(!offer)return finish(null);
            contents.send(OFFER,offer);child.show();
          }catch{finish(null);}
        });
        timer=setTimeout(()=>finish(null),timeoutMs);
        Promise.resolve(child.loadFile(html)).catch(()=>finish(null));
      }catch{finish(null);}
    });
  };
}
module.exports={OFFER,DECISION,createExactReviewer};

