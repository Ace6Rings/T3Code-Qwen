// SPDX-License-Identifier: MIT. Ace6Rings, AI-assisted portable candidate.
// Builds only a structurally checked Windows payload; intentionally never launches Electron.
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createPackageWithOptions, getRawHeader } from '@electron/asar';
import * as Effect from 'effect/Effect';
import * as NodeServices from '@effect/platform-node/NodeServices';
import { packWindowsServerAsar, pruneOnnxBindings, pruneCursorSdkBuilds, stageCursorSdkPlatformPackages, resolveClerkPasskeyNativeArtifacts, resolveKeyringNativeArtifacts, WINDOWS_NATIVE_ASAR_UNPACK_GLOB } from './build-desktop-artifact.ts';
const [repoArg, toolArg] = process.argv.slice(2); if (!repoArg || !toolArg) throw Error('fixed stage arguments required');
const repo = await fs.realpath(repoArg), tools = await fs.realpath(toolArg);
const sourceClosure = path.join(tools,'physical-runtime-closure-v2');
const output = path.join(tools,'portable-package-candidate-v1');
const app = path.join(output,'app-input'), server=path.join(output,'server-input'), packed=path.join(output,'win-unpacked'), resources=path.join(packed,'resources');
const digest = async (p:string) => createHash('sha256').update(await fs.readFile(p)).digest('hex');
const mustDigest=async(p:string,want:string)=>{if(await digest(p)!==want)throw Error('pinned input differs: '+path.basename(p));};
await mustDigest(path.join(sourceClosure,'closure-manifest.json'),'b10d1df85652352a075d92596afa56afd68cee78a3aff4f849fff2b1e25395ac');
const closure=JSON.parse(await fs.readFile(path.join(sourceClosure,'closure-manifest.json'),'utf8'));
const monitor=path.join(repo,'native/resource-monitor/target/x86_64-pc-windows-msvc/release/t3-resource-monitor.exe');
await mustDigest(monitor,'894d5b41759a354fc5670300baa587e7d22f21513b930f27858745f2e82cbc3b');
const electron=path.join(tools,'electron-v44.13.3-win32-x64');
await mustDigest(path.join(electron,'electron.exe'),'b0e3f0fb05b7164eb51a7aa883d37b378951b454bda38d469f7cfe0712dff24f');
await fs.mkdir(output);await fs.mkdir(app);await fs.mkdir(server);await fs.mkdir(packed);await fs.mkdir(resources);
const noMaps=(src:string)=>!src.endsWith('.map')&&!src.endsWith('.d.cts');
// Verify every input package member again before the physical copy; no unpinned installs.
for(const lane of ['desktop','server']){
 const input=path.join(sourceClosure,lane,'node_modules'), dest=path.join(lane==='desktop'?app:server,'node_modules');
 for(const pkg of closure.lanes[lane].snapshots){const key:string=pkg.snapshot; const n=key.slice(0,key.lastIndexOf('@',key.indexOf('(')===-1?undefined:key.indexOf('(')-1)); const prefix=path.join(input,n); for(const f of pkg.files){await mustDigest(path.join(prefix,...f.path.split('/')),f.sha256);}}
 await fs.cp(input,dest,{recursive:true,errorOnExist:true,force:false,filter:noMaps});
}
// Match source packer's native loader placements, including exact duplicate binaries.
for(const [base,artifacts] of [['@clerk/electron-passkeys',resolveClerkPasskeyNativeArtifacts('win','x64')],['@napi-rs/keyring',resolveKeyringNativeArtifacts('win','x64')]] as const){
 for(const artifact of artifacts){const src=path.join(app,'node_modules',artifact.packageName,artifact.binaryFileName), dest=path.join(app,'node_modules',base,artifact.binaryFileName); await fs.copyFile(src,dest,1);if(await digest(src)!==await digest(dest))throw Error('native duplicate digest');}
}
await fs.mkdir(path.join(app,'apps/desktop'),{recursive:true}); await fs.cp(path.join(repo,'apps/desktop/dist-electron'),path.join(app,'apps/desktop/dist-electron'),{recursive:true,filter:noMaps});
await fs.cp(path.join(repo,'apps/desktop/resources'),path.join(app,'apps/desktop/resources'),{recursive:true,filter:noMaps});
await fs.cp(path.join(repo,'apps/desktop/resources'),path.join(app,'apps/desktop/prod-resources'),{recursive:true,filter:noMaps});
for(const d of ['resources','prod-resources']) await fs.copyFile(path.join(repo,'assets/prod/t3-black-windows.ico'),path.join(app,'apps/desktop',d,'icon.ico'));
await fs.mkdir(path.join(server,'apps/server'),{recursive:true});await fs.cp(path.join(repo,'apps/server/dist'),path.join(server,'apps/server/dist'),{recursive:true,filter:noMaps});
await fs.writeFile(path.join(app,'package.json'),JSON.stringify({name:'t3code',productName:'T3 Code QwenPool Portable Candidate',version:'0.1.17',buildVersion:'0.1.17',t3codeCommitHash:'a067a868acb8e737b3e7296a2a4c5151cc995ea0',private:true,main:'apps/desktop/dist-electron/boot.cjs',license:'MIT'},null,2),{flag:'wx'});
await fs.writeFile(path.join(server,'package.json'),JSON.stringify({name:'t3code-server',version:'0.1.17',private:true,license:'MIT'},null,2),{flag:'wx'});
// Official Windows-specific pruners and ASAR helper operate on these fresh stage directories only.
const run=<A,E>(e:Effect.Effect<A,E,any>)=>Effect.runPromise(Effect.scoped(Effect.provide(e,NodeServices.layer)) as Effect.Effect<A,E>);
await run(pruneOnnxBindings(server,'win','x64'));await run(pruneCursorSdkBuilds(server));
await run(stageCursorSdkPlatformPackages(path.join(server,'node_modules'),path.join(resources,'node_modules/@cursor')));
await run(packWindowsServerAsar({sourceDir:server,asarPath:path.join(resources,'server.asar'),arch:'x64'}));
await createPackageWithOptions(app,path.join(resources,'app.asar'),{dot:true,unpack:WINDOWS_NATIVE_ASAR_UNPACK_GLOB,globOptions:{cwd:app}});
await fs.mkdir(path.join(resources,'resource-monitor'));await fs.copyFile(monitor,path.join(resources,'resource-monitor','t3-resource-monitor.exe'));
// Copy original official Electron core; skip only default_app.asar and source packer's unused locales.
for(const item of await fs.readdir(electron,{withFileTypes:true})){
 if(item.name==='resources')continue;
 if(item.name==='locales'){await fs.mkdir(path.join(packed,'locales'));await fs.copyFile(path.join(electron,'locales/en-US.pak'),path.join(packed,'locales/en-US.pak'));continue;}
 const dest=path.join(packed,item.name==='electron.exe'?'T3 Code QwenPool.exe':item.name);await fs.cp(path.join(electron,item.name),dest,{recursive:item.isDirectory(),errorOnExist:true,force:false});
}
const exe=path.join(packed,'T3 Code QwenPool.exe');await mustDigest(exe,'b0e3f0fb05b7164eb51a7aa883d37b378951b454bda38d469f7cfe0712dff24f');
const require=createRequire(import.meta.url);const fuses=require(path.join(repo,'node_modules/.pnpm/@electron+fuses@1.8.0/node_modules/@electron/fuses'));
const before=await fuses.getCurrentFuseWire(exe);await fuses.flipFuses(exe,{version:fuses.FuseVersion.V1,[fuses.FuseV1Options.EnableNodeCliInspectArguments]:false});const after=await fuses.getCurrentFuseWire(exe);
if(after[fuses.FuseV1Options.EnableNodeCliInspectArguments]!==48||after[fuses.FuseV1Options.RunAsNode]!==before[fuses.FuseV1Options.RunAsNode])throw Error('fuse verification failed');
for(const k of Object.keys(before))if(k!==String(fuses.FuseV1Options.EnableNodeCliInspectArguments)&&before[k]!==after[k])throw Error('unexpected fuse change');
// Static archive walk only; upstream full validator starts Electron and is deliberately NOT called.
const results:Record<string,unknown>={};
for(const name of ['app.asar','server.asar']){
 const file=path.join(resources,name), header=getRawHeader(file).header;
 let members=0,unpacked=0;const keys=new Set<string>();
 async function walk(dir:any,prefix=''){for(const [n,e] of Object.entries(dir.files) as [string,any][]){if(!n||n==='.'||n==='..'||/[\\/:]/.test(n))throw Error('unsafe archive member');const k=prefix+n;if(keys.has(k))throw Error('duplicate archive member');keys.add(k);if(e.files){await walk(e,k+'/');continue;}if(e.link)throw Error('unexpected archive link');members++;if(e.unpacked){unpacked++;const st=await fs.stat(path.join(resources,name+'.unpacked',...k.split('/')));if(!st.isFile()||st.size!==e.size)throw Error('missing/mismatched unpacked member');}}}
 await walk(header);for(const k of name==='app.asar'?['package.json','apps/desktop/dist-electron/boot.cjs','apps/desktop/dist-electron/main.cjs']:['apps/server/dist/bin.mjs','apps/server/dist/client/index.html','node_modules/@ff-labs/fff-node/dist/index.js'])if(!keys.has(k))throw Error('required archive entry absent: '+k);
 if(name==='server.asar'&&!unpacked)throw Error('native sidecar files absent');results[name]={members,unpacked,sha256:await digest(file)};
}
await fs.writeFile(path.join(output,'STATIC-QUALIFICATION.json'),JSON.stringify({status:'UNSIGNED_PORTABLE_CANDIDATE_NOT_LAUNCHED',base:'a067a868acb8e737b3e7296a2a4c5151cc995ea0',source:'0.1.17',electron:'44.13.3',runtimeValidation:'not performed',compileCache:'not generated: would launch Electron',wsl:'not bundled/portable WSL disabled',fuseInspectionArgumentsDisabled:true,exeSha256:await digest(exe),archives:results},null,2),{flag:'wx'});
console.log(JSON.stringify(results));console.log('Static package candidate staged; no executable launched.');