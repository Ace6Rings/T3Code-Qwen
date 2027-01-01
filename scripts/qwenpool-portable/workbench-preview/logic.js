// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings (AI-assisted development)
(function(root,factory){
  const logic=factory();
  if(typeof module==='object'&&module.exports)module.exports=logic;
  else root.QPPreviewLogic=logic;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const MODEL='qwenpool/swift-iq3';
  const ENDPOINT='http://127.0.0.1:18769/v1/chat/completions';
  const CAPS=Object.freeze({inputUnits:4096,outputTokens:192,contextTokens:65536});
  const MODELS=Object.freeze([
    {id:'auto',name:'Auto',available:true},
    {id:MODEL,name:'Qwen Swift IQ3',available:true},
    {id:'qwenpool/swift-iq4',name:'Swift IQ4 · not qualified',available:false},
    {id:'qwenpool/glimmer',name:'Glimmer · future parent',available:false}
  ]);
  const FIELDS=[['base',160],['scope',1200],['goal',2500],['contract',4096],['deliver',1000],['acceptance',1000],['stop',600]];
  const SAMPLE=Object.freeze({version:1,taskId:'fixture-leaf-01',base:'synthetic-example-v1',scope:'Only the synthetic function described below. No files, tools or external changes.',goal:'Correct a small arithmetic function.',contract:'The intended function returns x+1 for integer x; the supplied example returns x-1.',deliver:'One minimal replacement expression and rationale.',acceptance:'Parent independently verifies x=0 and x=4.',stop:'Report a blocker if the provided requirements are insufficient.',contextTokens:4096,maxOutputTokens:128});
  function text(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||v.includes('\0'))throw Error('Complete every scoped text field within its limit.');return v;}
  function integer(v,lo,hi){if(!Number.isSafeInteger(v)||v<lo||v>hi)throw Error('Input/output/context limit is outside the daily profile.');return v;}
  function contentFor(p){
    return 'You are a bounded text-only QwenPool leaf. Return only the requested artifact or an honest blocker. Do not use tools, access files, delegate, contact services, or execute changes.\n'+
      'TASK '+p.taskId+' | base '+p.base+'\nScope: '+p.scope+'\nGoal: '+p.goal+'\nContract: '+p.contract+'\nDeliver: '+p.deliver+'\nAcceptance: '+p.acceptance+'\nStop: '+p.stop;
  }
  function route(selection,mode){
    if(mode!=='local')throw Error('Layered/peer/mobile deployment is a preview only and cannot submit a local API job.');
    if(selection==='auto'||selection===MODEL)return MODEL;
    throw Error('That model is not qualified for the daily text-leaf profile.');
  }
  function plan(packet,selection='auto',mode='local'){
    if(!packet||typeof packet!=='object'||Array.isArray(packet)||packet.version!==1||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,74}$/.test(packet.taskId||''))throw Error('Invalid bounded leaf packet.');
    const allowed=['version','taskId',...FIELDS.map(([k])=>k),'contextTokens','maxOutputTokens','inputEstimate'];
    if(Object.keys(packet).some(k=>!allowed.includes(k)))throw Error('Unexpected packet field; no file/tool uploads.');
    const p={version:1,taskId:packet.taskId};
    for(const [k,max] of FIELDS)p[k]=text(packet[k],max);
    p.contextTokens=integer(packet.contextTokens,2,CAPS.contextTokens);
    p.maxOutputTokens=integer(packet.maxOutputTokens,1,CAPS.outputTokens);
    const content=contentFor(p), measured=32+new TextEncoder().encode(content).length+16;
    if(measured>CAPS.inputUnits)throw Error('Conservative input exceeds 4096 units; reduce the supplied scope.');
    p.inputEstimate=packet.inputEstimate===undefined?measured:integer(packet.inputEstimate,1,CAPS.inputUnits);
    if(p.inputEstimate<measured||p.inputEstimate+p.maxOutputTokens>p.contextTokens)throw Error('Input estimate plus output does not fit caller context; increase valid context or reduce scope.');
    const model=route(selection,mode);
    return {model,packet:p,measured,endpointContract:ENDPOINT,body:{model,messages:[{role:'user',content}],max_tokens:p.maxOutputTokens,stream:false},fixtureOnly:true};
  }
  function layered(profile,goal){
    text(goal,2500);
    if(!['hybrid','local-parent'].includes(profile))throw Error('Unknown preview profile.');
    const roles=profile==='hybrid'?[
      {tier:'1',name:'Orchestrator',model:'Existing authorized parent (e.g. Sol or Astra)',scope:'Own architecture, split coherent subsystem boundaries, freeze global acceptance and integrate results.'},
      {tier:'2',name:'Subsystem owner',model:'Authorized lower-tier parent',scope:'Review one subsystem, generate disjoint task packets, independently verify leaf work.'},
      {tier:'3',name:'Implementation leaf',model:'Qwen Swift IQ3, when eligible',scope:'Execute only the authorized bounded text packet; deliver candidate to its parent.'}
    ]:[
      {tier:'1',name:'Local parent',model:'Glimmer/Agnes or other verified capable parent — not qualified here',scope:'Own decomposition, acceptance and integration; block if the local parent is unavailable.'},
      {tier:'2',name:'Implementation leaf',model:'Qwen Swift IQ3, when eligible',scope:'Return a scoped candidate for independent parent verification.'}
    ];
    return {fixtureOnly:true,profile,goal,roles,status:'Preview only — no parent, peer or worker was contacted.'};
  }
  function makeMockAdapter(){
    let active=null,history=[],seq=0;
    const get=id=>history.find(j=>j.id===id);
    function move(id,from,to){
      const j=get(id);if(!j||j.state!==from)throw Error('Fixture transition not permitted.');
      j.state=to;if(['candidate','denied','cancelled'].includes(to))active=null;
      return {...j};
    }
    return {
      submit(plan){
        if(active)throw Error('One fixture leaf is active. Finish or deny it first.');
        const verified=typeof plan==='object'&&plan.fixtureOnly===true&&plan.model===MODEL&&plan.endpointContract===ENDPOINT;
        if(!verified)throw Error('Only an approved local text-leaf fixture can be simulated.');
        const j={id:'mock-'+(++seq),taskId:plan.packet.taskId,model:plan.model,state:'owner_review',scope:plan.packet.scope,goal:plan.packet.goal,maxOutputTokens:plan.packet.maxOutputTokens,inputUnits:plan.measured,fixtureOnly:true};
        active=j.id;history.push(j);return {...j};
      },
      approve:id=>move(id,'owner_review','running'),
      deny:id=>move(id,'owner_review','denied'),
      complete(id){const result=move(id,'running','candidate');return {...result,content:'Synthetic candidate only. Parent would independently verify the requested artifact.',finishReason:'stop',usage:null,receipt:null,requiresIndependentAcceptance:true};},
      cancel:id=>move(id,'running','cancelled'),
      list:()=>history.map(j=>({...j})),
      active:()=>active,
      reset:()=>{active=null;history=[];seq=0;}
    };
  }
  return {CAPS,MODEL,MODELS,ENDPOINT,FIELDS,SAMPLE,contentFor,route,plan,layered,makeMockAdapter};
});
