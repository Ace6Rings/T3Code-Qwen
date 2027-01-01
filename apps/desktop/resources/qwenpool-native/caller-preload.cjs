// SPDX-License-Identifier: AGPL-3.0-only; Ace6Rings, AI-assisted development.
'use strict';
// Sandboxed preload; no generic renderer IPC, credential or transport surface.
const {ipcRenderer}=require('electron');
const ids=['base','scope','goal','contract','deliver','acceptance','stop'];
window.addEventListener('DOMContentLoaded',()=>{
 const $=id=>document.getElementById(id),button=$('submit'),status=$('status'),result=$('result');
 if(!button||!status||!result||ids.some(id=>!$(id)))return;
 let busy=false;button.disabled=false;
 button.addEventListener('click',async()=>{
  if(busy)return;busy=true;button.disabled=true;result.textContent='';status.textContent='Waiting for full native task review and separate host admission.';
  try{
   const p={version:1,taskId:$('taskId').value,contextTokens:8192,maxOutputTokens:Number($('maxOutputTokens').value),inputEstimate:4096};for(const id of ids)p[id]=$(id).value;
   const x=await ipcRenderer.invoke('qwenpool:local-text:submit-v1',p);
   if(x&&['candidate','incomplete'].includes(x.status)&&typeof x.content==='string'){
    status.textContent='Candidate only; independent acceptance required. Reconcile coordinator ledger before another request.';result.textContent=x.content;
   }else status.textContent='Request unavailable or unconfirmed. Inspect owner ledger; no automatic retry.';
  }catch{status.textContent='Request unavailable. Inspect owner ledger; no automatic retry.';}finally{busy=false;button.disabled=false;}
 });
});