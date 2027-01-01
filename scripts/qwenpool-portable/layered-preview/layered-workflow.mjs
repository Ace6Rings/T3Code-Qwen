// SPDX-License-Identifier: MIT
// Offline contract preview only. No transport, provider calls, credentials or tool execution.
import {createHash} from 'node:crypto';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);
const text=(x,max=4096)=>typeof x==='string'&&x.trim().length>0&&Buffer.byteLength(x,'utf8')<=max&&!x.includes('\0');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fail=x=>{throw Error(x)};
const keys=(x,required)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===required.length&&required.every(k=>Object.hasOwn(x,k));
const own=(a,b)=>a===b;
function check(condition,message){if(!condition)fail(message)}
function freeze(x){if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x)}return x}
function fingerprint(x){return createHash('sha256').update(JSON.stringify(x)).digest('hex')}
export const SWIFT_LIMITS=Object.freeze({model:'qwenpool/swift-iq3',inputUnits:4096,outputTokens:192,active:1,context:65536});
export function swiftUnits(message){return 48+Buffer.byteLength(message,'utf8')}

export function validateContract({mode,features,checks}){
 check(['local-two','hybrid-three'].includes(mode),'invalid mode');
 check(Array.isArray(features)&&features.length>=1&&features.length<=8,'invalid features');
 check(Array.isArray(checks)&&checks.length>=1&&checks.length<=32,'invalid checks');
 let fids=new Set(),cids=new Set();
 for(const f of features){
  check(keys(f,['id','input','output','acceptance'])&&id(f.id)&&text(f.input)&&text(f.output)&&Array.isArray(f.acceptance)&&f.acceptance.length>0&&f.acceptance.length<=8&&f.acceptance.every(id)&&new Set(f.acceptance).size===f.acceptance.length,'invalid feature');
  check(!fids.has(f.id),'duplicate feature');fids.add(f.id);
 }
 for(const c of checks){
  check(keys(c,['id','feature','owner','fixtureHash'])&&id(c.id)&&fids.has(c.feature)&&['parent','manager'].includes(c.owner)&&sha(c.fixtureHash),'invalid frozen check');
  check(mode!=='local-two'||c.owner==='parent','no manager in two layers');
  check(!cids.has(c.id),'duplicate check');cids.add(c.id);
 }
 for(const f of features) {
  check(f.acceptance.every(i=>checks.some(c=>c.id===i&&c.feature===f.id)),'unknown/mismatched acceptance');
  check(f.acceptance.some(i=>checks.some(c=>c.id===i&&c.owner==='parent')),'parent acceptance required');
 }
 const canonical={mode,features:features.map(f=>({id:f.id,input:f.input,output:f.output,acceptance:[...f.acceptance]})),checks:checks.map(c=>({id:c.id,feature:c.feature,owner:c.owner,fixtureHash:c.fixtureHash}))};
 return freeze({...canonical,hash:fingerprint(canonical)});
}

export function validateLeafProposal(contract,proposal){
 check(contract?.hash===validateContract(contract).hash,'contract mismatch');
 check(Array.isArray(proposal)&&proposal.length>=1&&proposal.length<=16,'invalid leaf proposal');
 const ids=new Set(),roles=contract.mode==='hybrid-three'?'manager':'parent';
 const tasks=proposal.map(t=>{
  check(keys(t,['id','feature','owner','objective','artifact','dependsOn','inputUnits','outputTokens'])&&id(t.id)&&id(t.feature)&&t.owner===roles&&text(t.objective,2048)&&id(t.artifact)&&Array.isArray(t.dependsOn)&&t.dependsOn.length<=8&&t.dependsOn.every(id)&&new Set(t.dependsOn).size===t.dependsOn.length,'invalid bounded task');
  check(contract.features.some(f=>f.id===t.feature)&&!ids.has(t.id),'unknown feature or duplicate task');
  check(Number.isSafeInteger(t.inputUnits)&&t.inputUnits>0&&t.inputUnits<=4096&&Number.isSafeInteger(t.outputTokens)&&t.outputTokens>0&&t.outputTokens<=512,'invalid task budget');
  ids.add(t.id);
  return {...t,dependsOn:[...t.dependsOn]};
 });
 check(new Set(tasks.map(t=>t.artifact)).size===tasks.length,'duplicate artifact ownership');
 check(contract.features.every(f=>tasks.some(t=>t.feature===f.id)),'feature missing task');
 for(const t of tasks)check(t.dependsOn.every(d=>ids.has(d)&&d!==t.id),'unknown/self dependency');
 const ordered=[],pending=[...tasks];
 while(pending.length){const i=pending.findIndex(t=>t.dependsOn.every(d=>ordered.some(x=>x.id===d)));check(i>=0,'cyclic dependency');ordered.push(...pending.splice(i,1))}
 return freeze({contractHash:contract.hash,tasks:ordered,hash:fingerprint({contractHash:contract.hash,tasks:ordered})});
}

// Only an advisory list from caller-supplied observations, never host proof or authorization.
export function candidatePreview({role,mode,inventory,inputUnits=0,outputTokens=0}){
 check(['parent','manager','leaf'].includes(role)&&['local-two','hybrid-three'].includes(mode)&&Array.isArray(inventory)&&inventory.length<=64,'bad preview');
 check(mode!=='local-two'||role!=='manager','no manager');
 check(Number.isSafeInteger(inputUnits)&&inputUnits>=0&&Number.isSafeInteger(outputTokens)&&outputTokens>=0,'bad limits');
 const seen=new Set();
 for(const c of inventory){check(keys(c,['id','model','local','role','qualified','available','approved','inputUnits','outputTokens','active'])&&id(c.id)&&text(c.model,128)&&['parent','manager','leaf'].includes(c.role)&&['local','qualified','available','approved'].every(k=>typeof c[k]==='boolean')&&['inputUnits','outputTokens','active'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0)&&!seen.has(c.id),'invalid inventory');seen.add(c.id)}
 return freeze(inventory.filter(c=>c.role===role&&c.qualified&&c.available&&c.approved&&c.active===0&&(mode!=='local-two'||c.local)&&c.inputUnits>=inputUnits&&c.outputTokens>=outputTokens&&
 (c.model!==SWIFT_LIMITS.model||(role==='leaf'&&c.local&&inputUnits<=4096&&outputTokens<=192)))
 .sort((a,b)=>Number(b.local)-Number(a.local)||(a.id<b.id?-1:a.id>b.id?1:0)).map(c=>({id:c.id,model:c.model,manualConsentRequired:true})));
}

export function swiftPacket(message,maxTokens,context){
 check(text(message,4096)&&swiftUnits(message)<=SWIFT_LIMITS.inputUnits,'Swift input exceeds conservative limit');
 check(Number.isSafeInteger(maxTokens)&&maxTokens>0&&maxTokens<=192,'Swift output exceeds verified limit');
 check(Number.isSafeInteger(context)&&context>0&&context<=65536&&swiftUnits(message)+maxTokens<=context,'Swift context exceeds limit');
 return freeze({model:SWIFT_LIMITS.model,messages:[{role:'user',content:message}],max_tokens:maxTokens,stream:false});
}

// Compact independent evidence preview. Outputs/commands are neither interpreted nor executed.
export function assessEvidence(contract,plan,{leafReceipts,checkReceipts}){
 check(contract?.hash===validateContract(contract).hash,'contract mismatch');
 check(plan?.hash===validateLeafProposal(contract,plan.tasks).hash,'plan mismatch');
 check(Array.isArray(leafReceipts)&&leafReceipts.length<=plan.tasks.length&&Array.isArray(checkReceipts)&&checkReceipts.length<=contract.checks.length,'invalid receipts');
 const byLeaf=new Map(),byCheck=new Map(),issues=[];
 for(const r of leafReceipts){
  check(keys(r,['id','status','artifactHash','planHash'])&&['candidate','blocked','uncertain'].includes(r.status)&&(r.artifactHash===null||sha(r.artifactHash))&&r.planHash===plan.hash&&plan.tasks.some(t=>t.id===r.id)&&!byLeaf.has(r.id),'invalid leaf receipt');
  check(r.status==='candidate'?sha(r.artifactHash):r.artifactHash===null,'invalid artifact evidence');byLeaf.set(r.id,r)
 }
 // Each check receipt must bind to the approved fixture, feature and exact candidate artifact set.
 for(const r of checkReceipts){
  check(keys(r,['id','owner','fixtureHash','candidateSetHash','status'])&&['pass','fail','blocked','uncertain'].includes(r.status)&&sha(r.candidateSetHash)&&!byCheck.has(r.id),'invalid check receipt');
  const c=contract.checks.find(x=>x.id===r.id);check(c&&r.owner===c.owner&&r.fixtureHash===c.fixtureHash,'wrong check ownership/fixture');byCheck.set(r.id,r)
 }
 for(const f of contract.features){
  const tasks=plan.tasks.filter(t=>t.feature===f.id);
  if(tasks.some(t=>byLeaf.get(t.id)?.status!=='candidate')){issues.push({feature:f.id,reason:'missing-or-unaccepted-candidate'});continue}
  const candidateSetHash=fingerprint(tasks.map(t=>[t.id,byLeaf.get(t.id).artifactHash]));
  for(const cid of f.acceptance){const r=byCheck.get(cid);if(!r||r.status!=='pass'||r.candidateSetHash!==candidateSetHash)issues.push({feature:f.id,check:cid,reason:'missing-failed-or-unbound-check'})}
 }
 return freeze({status:issues.length?'not-ready':'review-ready',issues,manualParentReviewRequired:true});
}
export function candidateSetFingerprint(plan,feature,leafReceipts){
 const tasks=plan.tasks.filter(t=>t.feature===feature);
 check(tasks.length>0,'unknown feature');
 return fingerprint(tasks.map(t=>{const r=leafReceipts.find(x=>x.id===t.id);check(r?.status==='candidate'&&sha(r.artifactHash)&&r.planHash===plan.hash,'candidate missing');return [t.id,r.artifactHash]}));
}
