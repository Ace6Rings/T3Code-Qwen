// SPDX-License-Identifier: MIT
// An intentionally offline example. No callable transport or credential parameters.
import {validateContract,validateLeafProposal,swiftPacket,swiftUnits} from './layered-workflow.mjs';
const own=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function previewApprovedLeaf(contract,plan,approval,context){
 if(!contract||contract.hash!==validateContract(contract).hash||!plan||plan.hash!==validateLeafProposal(contract,plan.tasks).hash)throw Error('contract or plan changed');
 if(!own(approval,['planHash','taskId','consent'])||approval.planHash!==plan.hash||approval.consent!==true)throw Error('explicit mock approval required');
 const task=plan.tasks.find(x=>x.id===approval.taskId);
 if(!task||task.dependsOn.length)throw Error('only dependency-free leaves qualify for the isolated mock');
 // Exact v0.1.3 helper input schema. Base binds the approved plan, not a Git revision.
 const f=contract.features.find(x=>x.id===task.feature);
 const leafPacket={
  version:1,taskId:task.id,base:plan.hash,scope:'Logical artifact: '+task.artifact,
  goal:task.objective,contract:'Input: '+f.input+'\nOutput: '+f.output,deliver:'Return one candidate text artifact.',
  acceptance:'Independent acceptance IDs: '+f.acceptance.join(', '),stop:'Report an honest blocker; no tools, delegation, retries or file access.',
  contextTokens:context,maxOutputTokens:task.outputTokens,inputEstimate:task.inputUnits
 };
 for(const [k,max] of [['base',160],['scope',1200],['goal',2500],['contract',4096],['deliver',1000],['acceptance',1000],['stop',600]]) {
  const v=leafPacket[k];if(typeof v!=='string'||v.length>max||!v.trim()||v.includes('\0'))throw Error('helper field out of bounds');
 }
 const content='You are a bounded text-only QwenPool leaf. Return only the requested artifact or an honest blocker. Do not use tools, access files, delegate, contact services, or execute changes.\n'+
  'TASK '+leafPacket.taskId+' | base '+leafPacket.base+'\nScope: '+leafPacket.scope+'\nGoal: '+leafPacket.goal+'\nContract: '+leafPacket.contract+'\nDeliver: '+leafPacket.deliver+'\nAcceptance: '+leafPacket.acceptance+'\nStop: '+leafPacket.stop;
 const measured=swiftUnits(content);
 if(measured>task.inputUnits||task.inputUnits+task.outputTokens>context)throw Error('approved leaf budget too small');
 const body=swiftPacket(content,task.outputTokens,context);
 return Object.freeze({leafPacket:Object.freeze(leafPacket),body,measuredInputUnits:measured});
}
// Inject a scripted candidate fixture as DATA, not a function or transport implementation.
export function mockCaller(contract,plan,approval,context,fixture){
 const packet=previewApprovedLeaf(contract,plan,approval,context);
 if(!own(fixture,['taskId','status','artifactHash'])||fixture.taskId!==approval.taskId||
   !['candidate','blocked','uncertain'].includes(fixture.status)||(fixture.status==='candidate'?!sha(fixture.artifactHash):fixture.artifactHash!==null))throw Error('invalid mock completion');
 return Object.freeze({packet,simulated:true,receipt:Object.freeze({id:fixture.taskId,status:fixture.status,artifactHash:fixture.artifactHash,planHash:plan.hash})});
}
