// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
const helper=require('./qwenpool-leaf.cjs');
const CHANNEL='qwenpool:local-text:submit-v1';
const CONFIG=Object.freeze({version:1,url:'http://127.0.0.1:18769/v1/chat/completions',model:helper.MODEL,
  limits:Object.freeze({inputUnits:4096,outputTokens:192,contextTokens:65536}),timeoutMs:740000});
const denied=code=>({status:'error',code,admissionUnknown:false,retry:false});
function makeLocalCaller({safeStorage,platform,confirm,clipboard,runner=helper.run}){
  let encrypted=null,busy=false,unresolved=false,closed=false;
  const status=()=>({enabled:!!encrypted&&!closed,busy,unresolved,model:CONFIG.model,outputTokens:192,inputUnits:4096});
  function protectedStorage(){
    try{
      return safeStorage.isEncryptionAvailable()&&(platform!=='linux'||['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(safeStorage.getSelectedStorageBackend()));
    }catch{return false;}
  }
  function disable(){
    if(encrypted)encrypted.fill(0);
    encrypted=null;
  }
  // Native menu only. No IPC exposes clipboard or credentials.
  async function configureFromClipboard(){
    if(closed||busy||unresolved||!protectedStorage())return denied('unavailable');
    busy=true;
    try{
      if(!await confirm('setup','Review the coordinator ledger before enabling. Copy only a newly issued scoped coordinator key. The OS clipboard and clipboard history may retain secrets; disable sync/history before copying. This app does not save the key, and it is cleared on close.'))return denied('declined');
      if(closed||!protectedStorage())return denied('unavailable');
      const key=helper.approvedKey({QWENPOOL_CALLER_API_KEY:clipboard.readText()});
      const next=safeStorage.encryptString(key);
      if(!Buffer.isBuffer(next)||!next.length)throw Error();
      if(closed){next.fill(0);return denied('unavailable');}
      disable();encrypted=next;
      // Clipboard is not modified, nor is it reread. Owner must clear it separately.
      return {status:'enabled'};
    }catch{return denied('configuration_failed');}
    finally{busy=false;}
  }
  async function acknowledge(){
    if(closed||busy||!unresolved)return denied('unavailable');
    busy=true;
    try{
      if(!await confirm('ledger','Check the host/coordinator records and ensure any earlier job has settled before enabling another request. No automatic retry.'))return denied('declined');
      if(closed)return denied('unavailable');
      unresolved=false;return {status:'acknowledged'};
    }catch{return denied('confirmation_failed');}
    finally{busy=false;}
  }
  async function submit(raw,isCurrent=()=>false){
    const live=()=>{try{return isCurrent()===true;}catch{return false;}};
    if(!live()||closed||busy||unresolved||!encrypted||!protectedStorage())return denied('unavailable');
    busy=true;let sent=false;
    try{
      // No request until the exact shape is validated and native owner confirms.
      const p=helper.plan(raw,CONFIG);
      let key=safeStorage.decryptString(encrypted);
      if(p.body.messages[0].content.includes(key))return denied('credential_in_packet');
      if(!await confirm('submit',p.body.messages[0].content+'\nInput unit budget: '+p.measured+'; maximum output: '+p.packet.maxOutputTokens+'; model: '+CONFIG.model+'\nThe host must separately admit this job.'))return denied('declined');
      if(!live()||closed||!encrypted||!protectedStorage())return denied('unavailable');
      // Block a stale key or revocation between confirmation and dispatch.
      const current=safeStorage.decryptString(encrypted);
      if(current!==key||!live())return denied('unavailable');
      sent=true;unresolved=true;
      const result=await runner(p.packet,CONFIG,current);
      key='';
      // Remain latched until explicit, independent owner ledger acknowledgement.
      // Even a successful response may be lost if the renderer closes before displaying it.
      if(!result||!['candidate','incomplete'].includes(result.status)||typeof result.content!=='string'||result.content.includes(current))return {status:'error',code:'invalid_reply',admissionUnknown:true,retry:false};
      if(closed||!live())return {status:'error',code:'stale_frame',admissionUnknown:true,retry:false};
      return result;
    }catch(error){
      if(sent)return {status:'error',code:'request_unconfirmed',admissionUnknown:true,retry:false};
      return denied('invalid_or_unavailable');
    }finally{busy=false;}
  }
  return {status,configureFromClipboard,acknowledge,submit,disable,close(){closed=true;disable();}};
}
function registerLocalCaller({ipcMain,expectedContents,expectedUrl,bridge}){
  // Bind each admission to one window, main frame, URL and navigation epoch.
  // Any navigation, including a same-URL reload or subframe navigation, revokes
  // the outstanding action conservatively. A renderer crash also revokes.
  if(!expectedContents||typeof expectedUrl!=='string'||!expectedUrl||typeof expectedContents.on!=='function'||typeof expectedContents.removeListener!=='function')return ()=>{};
  const events=['will-navigate','did-start-navigation','did-navigate','did-navigate-in-page','render-process-gone','destroyed'];
  let epoch=0,disposed=false,invalidated=false;
  const stale=()=>({status:'error',code:'stale_frame',admissionUnknown:true,retry:false});
  const invalidate=()=>{epoch++;};
  const permanentlyInvalidate=()=>{invalidated=true;invalidate();};
  for(const name of events)expectedContents.on(name,permanentlyInvalidate);
  ipcMain.handle(CHANNEL,async(event,packet)=>{
    const frame=event?.senderFrame,admissionEpoch=epoch;
    const isCurrent=()=>{
      try{return !disposed&&!invalidated&&epoch===admissionEpoch&&!!frame&&event.sender===expectedContents&&
        !expectedContents.isDestroyed()&&!frame.detached&&frame===expectedContents.mainFrame&&frame.url===expectedUrl&&expectedContents.getURL()===expectedUrl;}
      catch{return false;}
    };
    if(!isCurrent())return denied('untrusted_sender');
    const result=await bridge.submit(packet,isCurrent);
    return isCurrent()?result:stale();
  });
  return ()=>{
    if(disposed)return;disposed=true;invalidate();
    ipcMain.removeHandler(CHANNEL);
    for(const name of events)expectedContents.removeListener(name,permanentlyInvalidate);
  };
}

module.exports={CHANNEL,CONFIG,makeLocalCaller,registerLocalCaller};

