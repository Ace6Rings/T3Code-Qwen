// SPDX-License-Identifier: MIT; Ace6Rings, AI-assisted portable gate.
'use strict';
const fs=require('node:fs');const path=require('node:path').win32;
const marker='{"schema":1,"mode":"qwenpool-portable"}\n';
const dirs=['electron','appdata','localappdata','t3home','provider-home','workspace','skills','opencode','xdg-config','xdg-data','xdg-cache','temp','bin'];
function canonical(s){return typeof s==='string'&&/^[A-Za-z]:\\/.test(s)&&!s.includes('\0')&&!s.slice(2).includes(':')&&!s.split('\\').some(x=>x==='.'||x==='..')&&path.normalize(s).toLowerCase()===s.toLowerCase();}
function equal(a,b){return canonical(a)&&canonical(b)&&a.toLowerCase()===b.toLowerCase();}
function validate(env,platform,io){
 if(platform!=='win32')throw Error('Windows portable profile required.');
 const e={};for(const [k,v] of Object.entries(env)){const key=k.toUpperCase();if(key in e)throw Error('Ambiguous environment.');e[key]=v;}
 const root=e.T3CODE_QWENPOOL_PORTABLE_ROOT; if(!canonical(root)||equal(root,path.parse(root).root))throw Error('Explicit canonical portable root required.');
 const values={T3CODE_QWENPOOL_PORTABLE_ROOT:root,T3CODE_DESKTOP_USER_DATA_DIR:path.join(root,'electron'),T3CODE_HOME:path.join(root,'t3home'),HOME:path.join(root,'provider-home'),USERPROFILE:path.join(root,'provider-home'),APPDATA:path.join(root,'appdata'),LOCALAPPDATA:path.join(root,'localappdata'),XDG_CONFIG_HOME:path.join(root,'xdg-config'),XDG_DATA_HOME:path.join(root,'xdg-data'),XDG_CACHE_HOME:path.join(root,'xdg-cache'),TEMP:path.join(root,'temp'),TMP:path.join(root,'temp')};
 for(const [key,value] of Object.entries(values))if(!equal(e[key],value))throw Error('Private environment mismatch.');
 if(e.T3CODE_QWENPOOL_LOCAL_CALLER_OPT_IN!==undefined&&e.T3CODE_QWENPOOL_LOCAL_CALLER_OPT_IN!=='1')throw Error('Invalid local caller opt-in.');
 if(e.T3CODE_TELEMETRY_ENABLED!=='false'||e.DO_NOT_TRACK!=='1'||e.T3CODE_DISABLE_AUTO_UPDATE!=='true')throw Error('Explicit telemetry/update opt-out required.');
 if(!canonical(e.SYSTEMROOT)||!equal(e.WINDIR,e.SYSTEMROOT)||!equal(e.COMSPEC,path.join(e.SYSTEMROOT,'System32','cmd.exe'))||e.PATH?.toLowerCase()!==(`${path.join(root,'bin')};${path.join(e.SYSTEMROOT,'System32')}`).toLowerCase())throw Error('Restricted PATH/system environment mismatch.');
 const allowed=new Set([...Object.keys(values),'T3CODE_QWENPOOL_LOCAL_CALLER_OPT_IN','T3CODE_TELEMETRY_ENABLED','DO_NOT_TRACK','T3CODE_DISABLE_AUTO_UPDATE','SYSTEMROOT','WINDIR','COMSPEC','PATH','PATHEXT','OS','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS']);
 if(Object.keys(e).some(k=>!allowed.has(k)))throw Error('Unexpected inherited environment.');
 for(const p of [root,...dirs.map(d=>path.join(root,d))]){const s=io.lstat(p);if(!s.isDirectory()||s.isSymbolicLink()||!equal(io.realpath(p),p))throw Error('Incomplete or redirected profile.');}
 const m=path.join(root,'qwenpool-portable-layout.json'), info=io.lstat(m);if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size!==Buffer.byteLength(marker)||!equal(io.realpath(m),m)||io.read(m)!==marker)throw Error('Invalid provisioning marker.');
 return root;
}
function validateNative(env=process.env){return validate(env,process.platform,{lstat:fs.lstatSync,realpath:fs.realpathSync.native,read:p=>fs.readFileSync(p,'utf8')});}
module.exports={validate,validateNative};