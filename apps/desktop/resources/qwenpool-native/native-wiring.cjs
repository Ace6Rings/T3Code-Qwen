// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
// No live registration. Only trusted native integration may supply the qualified
// scrollable exact-review UI. Native message box is never used to review a task.
const {createHash}=require('node:crypto');
const {makeLocalCaller,registerLocalCaller}=require('./bridge.cjs');
function prepareNativeIntegration({electron,window,routeUrl,isBundledFrontend,reviewExactPacket}){
  if(isBundledFrontend!==true||!window||!window.webContents)throw Error('Bundled native window required');
  if(typeof reviewExactPacket!=='function')throw Error('Qualified complete task review required; live caller disabled');
  const {dialog,clipboard,safeStorage,ipcMain}=electron;
  const options={
    setup:{title:'Enable local QwenPool for this session',button:'Import copied scoped key'},
    ledger:{title:'Reconcile coordinator record',button:'I verified the prior job settled'},
  };
  const confirm=async(kind,detail)=>{
    if(window.isDestroyed())return false;
    if(kind==='submit'){
      // The trusted reviewer must show the full immutable text without truncation,
      // and return its exact digest only after explicit human approval. This
      // interface is not proof of that UI; native qualification is a separate gate.
      const digest=createHash('sha256').update(detail,'utf8').digest('hex');
      const review=await reviewExactPacket({window,text:detail,digest});
      return !window.isDestroyed()&&review===digest;
    }
    const o=options[kind];
    if(!o)return false;
    const result=await dialog.showMessageBox(window,{type:'warning',title:o.title,message:o.title,
      detail,buttons:['Cancel',o.button],defaultId:0,cancelId:0,noLink:true});
    return !window.isDestroyed()&&result.response===1;
  };
  const bridge=makeLocalCaller({safeStorage,platform:process.platform,clipboard,confirm});
  const unregister=registerLocalCaller({ipcMain,expectedContents:window.webContents,expectedUrl:routeUrl,bridge});
  let disposed=false;
  function dispose(){if(disposed)return;disposed=true;unregister();bridge.close();}
  window.once('closed',dispose);
  return {
    importScopedKey:bridge.configureFromClipboard,
    reconcileOwnerLedger:bridge.acknowledge,
    disableLocalCaller:bridge.disable,
    inspectNativeStatus:bridge.status,
    dispose,
  };
}
module.exports={prepareNativeIntegration};

