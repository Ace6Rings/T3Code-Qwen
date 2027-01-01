// SPDX-License-Identifier: AGPL-3.0-only; Ace6Rings, AI-assisted integration.
'use strict';
const fs=require('node:fs');const path=require('node:path');const {pathToFileURL}=require('node:url');const {createHash,randomBytes}=require('node:crypto');
const MANIFEST_SHA='7b94ccd71ddb79a151f648c27731b78a5667792eab1611600146c365154f291c';
const hash=b=>createHash('sha256').update(b).digest('hex');
function verifyAssets(){
 const raw=fs.readFileSync(path.join(__dirname,'assets-manifest.json'));if(hash(raw)!==MANIFEST_SHA)throw Error('Local caller assets not qualified.');
 const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length!==10)throw Error('Invalid manifest.');const seen=new Set();
 for(const row of rows){if(!/^(?:review\/)?[a-z0-9.-]+$/.test(row.path)||seen.has(row.path)||!(/^[a-f0-9]{64}$/.test(row.sha256)))throw Error('Invalid manifest row.');seen.add(row.path);const file=path.join(__dirname,...row.path.split('/'));if(hash(fs.readFileSync(file))!==row.sha256)throw Error('Asset hash mismatch.');}
}
let active=false;
function openLocalCaller({electron,parent,qualified,ownerOptIn}){
 if(qualified!==true||ownerOptIn!==true||active||!parent||parent.isDestroyed()||!parent.webContents||parent.webContents.isDestroyed())return false;
 verifyAssets();const {prepareNativeIntegration}=require('./native-wiring.cjs');const {createExactReviewer}=require('./review/exact-review.cjs');
 const html=path.join(__dirname,'caller.html'),url=pathToFileURL(html).href,preload=path.join(__dirname,'caller-preload.cjs');const nonce=randomBytes(24).toString('hex');
 const parentEvents=["will-navigate","did-start-navigation","did-navigate-in-page","render-process-gone","destroyed"];let win,contents,native,closed=false,starts=0;active=true;const dispose=()=>{if(closed)return;closed=true;active=false;try{native?.dispose();}catch{}try{parent.removeListener('closed',dispose);for(const n of parentEvents)parent.webContents.removeListener(n,dispose);}catch{}try{if(win&&!win.isDestroyed())win.destroy();}catch{}};
 const current=()=>{try{return !closed&&!parent.isDestroyed()&&starts===1&&!win.isDestroyed()&&!contents.isDestroyed()&&contents.getURL()===url&&contents.mainFrame.url===url&&!contents.mainFrame.detached;}catch{return false;}};
 try{
  win=new electron.BrowserWindow({parent,show:false,title:'QwenPool local caller',width:880,height:780,minWidth:420,minHeight:480,webPreferences:{preload,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,devTools:false,spellcheck:false,partition:'qp-caller-'+nonce}});
  contents=win.webContents;contents.setWindowOpenHandler(()=>({action:'deny'}));contents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));contents.session.setPermissionCheckHandler(()=>false);contents.session.webRequest.onBeforeRequest((req,cb)=>cb({cancel:req.url!==url}));
  const deny=e=>{try{e.preventDefault();}catch{}dispose();};for(const n of ['will-navigate','will-frame-navigate','will-redirect','will-attach-webview'])contents.on(n,deny);
  contents.on('did-start-navigation',()=>{if(++starts!==1)dispose();});for(const n of ['did-navigate-in-page','render-process-gone','destroyed','did-fail-load'])contents.on(n,dispose);win.on('closed',dispose);parent.once('closed',dispose);for(const n of parentEvents)parent.webContents.on(n,dispose);
  contents.on('did-finish-load',()=>{
   if(!current()||native)return dispose();
   try{
    const reviewExactPacket=createExactReviewer({BrowserWindow:electron.BrowserWindow,ipcMain:electron.ipcMain,assetDir:path.join(__dirname,'review')});
    native=prepareNativeIntegration({electron,window:win,routeUrl:url,isBundledFrontend:true,reviewExactPacket});
    const action=fn=>()=>{if(!current())return dispose();Promise.resolve().then(()=>{if(current())return fn();}).catch(()=>dispose());};
    win.setMenu(electron.Menu.buildFromTemplate([{label:'QwenPool session',submenu:[{label:'Import copied scoped key',click:action(native.importScopedKey)},{label:'Reconcile owner ledger',click:action(native.reconcileOwnerLedger)},{label:'Disable local caller',click:action(native.disableLocalCaller)},{type:'separator'},{role:'close'}]}]));
    win.show();
   }catch{dispose();}
  });
  Promise.resolve(win.loadFile(html)).catch(dispose);return true;
 }catch{dispose();return false;}
}
module.exports={openLocalCaller,verifyAssets};