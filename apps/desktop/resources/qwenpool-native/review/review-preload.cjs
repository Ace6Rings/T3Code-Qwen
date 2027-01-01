// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
// Sandbox preload: no exported contextBridge API and no generic IPC methods.
const {ipcRenderer}=require('electron');
const OFFER='qwenpool-exact-review:offer-v1',DECISION='qwenpool-exact-review:decision-v1';
let offered=null,used=false,mounted=false;
function mount(){
  if(!offered||mounted)return;mounted=true;
  const text=document.getElementById('task-text'),digest=document.getElementById('digest'),scroll=document.getElementById('text-scroll');
  const approve=document.getElementById('approve'),cancel=document.getElementById('cancel'),status=document.getElementById('status');
  const current=offered;
  text.textContent=current.text;digest.textContent=current.digest;
  let reachedEnd=false;
  const update=()=>{
    if(scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-2)reachedEnd=true;
    approve.disabled=used||!reachedEnd;
    status.textContent=reachedEnd?'End of exact task reached. Review and choose explicitly.':'Scroll to the end of the exact task to enable approval.';
  };
  const commit=approved=>{
    if(used||(approved&&!reachedEnd))return;
    used=true;approve.disabled=true;cancel.disabled=true;
    ipcRenderer.send(DECISION,{nonce:current.nonce,digest:current.digest,epoch:current.epoch,approved});
  };
  scroll.addEventListener('scroll',update,{passive:true});
  window.addEventListener('resize',update);
  approve.addEventListener('click',()=>commit(true));
  cancel.addEventListener('click',()=>commit(false));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();commit(false);}});
  requestAnimationFrame(()=>{update();cancel.focus();});
}
ipcRenderer.once(OFFER,(_event,value)=>{
  if(!value||typeof value.text!=='string'||value.text.length>8192||
    typeof value.digest!=='string'||!/^[a-f0-9]{64}$/.test(value.digest)||
    typeof value.nonce!=='string'||!/^[a-f0-9]{48}$/.test(value.nonce)||value.epoch!==0)return;
  offered=Object.freeze({...value});
  if(document.readyState!=='loading')mount();
});
document.addEventListener('DOMContentLoaded',mount,{once:true});

