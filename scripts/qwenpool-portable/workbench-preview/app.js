// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings (AI-assisted development)
'use strict';
function mountQwenPoolPreview(root,logic){
  if(!root||!root.matches?.('[data-qp-workspace]')||!logic||typeof logic.makeMockAdapter!=='function')throw Error('Expected offline fixture workbench root and pure logic.');
  const document=root.ownerDocument;
  const owner=document.defaultView;
  const listeners=new owner.AbortController();
  const signal=listeners.signal;
  const Q=logic,$=id=>root.querySelector('[id="'+id+'"]'),adapter=Q.makeMockAdapter();

let mode='local',draft=null,currentPlan=null,currentLayer=null,model='auto',modalReturn=null;
const mobile=owner.matchMedia('(max-width:740px)');
function note(text){$('error').textContent=text||'';}
function bubble(role,text){const article=document.createElement('article');article.className='bubble '+(role==='You'?'user':'assistant');const title=document.createElement('span');title.className='author';title.textContent=role;const body=document.createElement('span');body.className='message-content';body.textContent=text;article.append(title,body);$('messages').append(article);$('hero').hidden=true;if(role==='You'){const title=text.slice(0,60);$('header-thread').textContent=title;$('thread-name').textContent=title;}$('transcript').scrollTop=$('transcript').scrollHeight;}
function syncDrawers(){
  const side=$('sidebar'),nav=$('workspace-nav');
  const sideOpen=mobile.matches&&side.classList.contains('open'),navOpen=mobile.matches&&nav.classList.contains('open');
  side.inert=mobile.matches&&!sideOpen;nav.inert=mobile.matches&&!navOpen;
  root.querySelector('.chat').inert=sideOpen||navOpen;
  $('status-toggle').setAttribute('aria-expanded',String(sideOpen));
  $('nav-toggle').setAttribute('aria-expanded',String(navOpen));
}
function sidebar(open=false){
  $('sidebar').classList.toggle('open',mobile.matches&&open);
  if(open)$('workspace-nav').classList.remove('open');
  syncDrawers();
}
function navDrawer(open=false){
  $('workspace-nav').classList.toggle('open',mobile.matches&&open);
  if(open)$('sidebar').classList.remove('open');
  syncDrawers();
}
const panelLabels={pool:'Pool status',jobs:'Job queue',workflow:'Layered workflow',settings:'Settings'};
function selectPanel(name,open=false){
  if(!Object.hasOwn(panelLabels,name))return;
  $('panel-title').textContent=panelLabels[name];
  for(const tab of root.querySelectorAll('[data-panel-tab]')){const active=tab.dataset.panelTab===name;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  for(const section of root.querySelectorAll('[data-panel-content]'))section.hidden=section.dataset.panelContent!==name;
  for(const item of root.querySelectorAll('.nav-row[data-nav]')){if(item.dataset.nav===name)item.setAttribute('aria-current','page');else item.removeAttribute('aria-current');}
  if(open&&mobile.matches){sidebar(true);$('status-close').focus();}
}
for(const item of root.querySelectorAll('[data-nav]'))item.onclick=()=>{
  const name=item.dataset.nav;
  if(name==='chat'){sidebar(false);navDrawer(false);for(const row of root.querySelectorAll('.nav-row[data-nav]')){if(row.dataset.nav==='chat')row.setAttribute('aria-current','page');else row.removeAttribute('aria-current');}$('goal').focus();}
  else{navDrawer(false);selectPanel(name,true);}
};
for(const tab of root.querySelectorAll('[data-panel-tab]')){
  tab.onclick=()=>selectPanel(tab.dataset.panelTab,false);
  tab.addEventListener('keydown',e=>{
    const names=Object.keys(panelLabels),i=names.indexOf(tab.dataset.panelTab);
    const next=e.key==='ArrowRight'?names[(i+1)%names.length]:e.key==='ArrowLeft'?names[(i+names.length-1)%names.length]:e.key==='Home'?names[0]:e.key==='End'?names.at(-1):null;
    if(next){e.preventDefault();selectPanel(next,false);$('tab-'+next).focus();}
  },{signal});
}
$('theme').onchange=()=>{const value=$('theme').value;if(['auto','light','dark'].includes(value))root.dataset.theme=value;};
$('nav-toggle').onclick=()=>{const open=!$('workspace-nav').classList.contains('open');navDrawer(open);if(open)$('nav-close').focus();};
$('nav-close').onclick=()=>{navDrawer(false);$('nav-toggle').focus();};
$('status-toggle').onclick=()=>{const open=!$('sidebar').classList.contains('open');sidebar(open);if(open)$('status-close').focus();};
$('status-close').onclick=()=>{sidebar(false);$('status-toggle').focus();};
mobile.addEventListener('change',()=>{sidebar(false);navDrawer(false);},{signal});
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||!mobile.matches||$('review-dialog').open)return;if($('sidebar').classList.contains('open'))$('status-close').click();else if($('workspace-nav').classList.contains('open'))$('nav-close').click();},{signal});
sidebar(false);navDrawer(false);

function enable(){const active=!!adapter.active();$('review').disabled=!$('goal').value.trim()||(mode==='local'&&active);$('reset').disabled=active;$('nav-new').disabled=active;}
function setMode(next){mode=next;$('mode-local').setAttribute('aria-pressed',String(next==='local'));$('mode-layer').setAttribute('aria-pressed',String(next==='layered'));$('model').disabled=next==='layered';$('review').textContent=next==='local'?'Review task':'Review plan';$('compose-note').textContent=next==='local'?'Text only · exact scope required · no auto file access':'Role preview only · no parent or peer called';note('');enable();}
$('mode-local').onclick=()=>setMode('local');
$('mode-layer').onclick=()=>setMode('layered');
$('model').onchange=()=>{model=$('model').value;enable();};
$('goal').oninput=()=>enable();
$('sample').onclick=()=>{draft={...Q.SAMPLE,taskId:'fixture-leaf-'+(adapter.list().length+1)};$('goal').value=draft.goal;setMode('local');$('goal').focus();};
$('layer-sample').onclick=()=>{draft=null;$('goal').value='Organize a hypothetical viewer reliability improvement into independently verified work packages.';setMode('layered');$('goal').focus();};
function fill(p){for(const [name,id] of [['taskId','taskId'],['base','base'],['scope','scope'],['goal','review-goal'],['contract','contract'],['deliver','deliver'],['acceptance','acceptance'],['stop','stop'],['contextTokens','context'],['maxOutputTokens','output']])$(id).value=p[name]??'';}
function fromFields(){return {version:1,taskId:$('taskId').value,base:$('base').value,scope:$('scope').value,goal:$('review-goal').value,contract:$('contract').value,deliver:$('deliver').value,acceptance:$('acceptance').value,stop:$('stop').value,contextTokens:Number($('context').value),maxOutputTokens:Number($('output').value)};}
function validate(){if(mode!=='local')return;currentPlan=null;try{currentPlan=Q.plan(fromFields(),model,'local');$('review-error').textContent='';$('budget-summary').textContent='Route: Swift IQ3 · '+currentPlan.measured+' / 4096 input units · '+currentPlan.packet.maxOutputTokens+' / 192 output tokens';$('request-preview').textContent=JSON.stringify({endpointContract:currentPlan.endpointContract,fixtureOnly:true,body:currentPlan.body},null,2);$('mock-submit').disabled=!!adapter.active();}catch(e){$('review-error').textContent=e.message;$('budget-summary').textContent='Task not ready for review.';$('request-preview').textContent='';$('mock-submit').disabled=true;}}
function showLayers(){currentLayer=Q.layered($('profile').value,$('goal').value);const dest=$('layer-cards');dest.replaceChildren();for(const r of currentLayer.roles){const c=document.createElement('div');c.className='card tier';const n=document.createElement('span');n.className='tier-num';n.textContent=r.tier;const body=document.createElement('div');const title=document.createElement('h3');title.textContent=r.name;const m=document.createElement('p');m.className='muted';m.textContent=r.model;const s=document.createElement('p');s.className='tiny';s.textContent=r.scope;body.append(title,m,s);c.append(n,body);dest.append(c);}}
$('profile').onchange=showLayers;
for(const id of ['taskId','base','scope','review-goal','contract','deliver','acceptance','stop','context','output'])$(id).addEventListener('input',validate,{signal});
$('review').onclick=()=>{modalReturn=document.activeElement;const dialog=$('review-dialog');if(mode==='local'){$('review-title').textContent='Review scoped task';$('local-review').hidden=false;$('layer-review').hidden=true;$('mock-submit').textContent='Simulate leaf review';fill({...draft,taskId:draft?.taskId||'fixture-leaf-'+(adapter.list().length+1),goal:$('goal').value,contextTokens:draft?.contextTokens||4096,maxOutputTokens:draft?.maxOutputTokens||128});validate();}else{$('review-title').textContent='Review layered workflow';$('local-review').hidden=true;$('layer-review').hidden=false;$('mock-submit').textContent='Show fixture plan';$('mock-submit').disabled=false;showLayers();}dialog.showModal();$('close-review').focus();};
function closeReview(){$('review-dialog').close();}
$('close-review').onclick=closeReview;$('review-cancel').onclick=closeReview;
$('review-dialog').addEventListener('close',()=>modalReturn?.focus(),{signal});
function renderJobs(){const jobs=$('jobs');jobs.replaceChildren();$('active-count').textContent=adapter.active()?'1':'0';const list=adapter.list();if(!list.length){const p=document.createElement('p');p.className='tiny';p.textContent='No simulated job yet.';jobs.append(p);}
for(const j of list.slice().reverse()){
 const row=document.createElement('div');row.className='card';const head=document.createElement('div');head.className='job-head';const name=document.createElement('strong');name.textContent=j.id;const tag=document.createElement('span');tag.className='pill';tag.textContent=({owner_review:'Owner review (mock)',running:'Running (mock)',candidate:'Candidate (mock)',denied:'Denied (mock)',cancelled:'Cancelled (mock)'})[j.state];head.append(name,tag);const p=document.createElement('p');p.className='tiny';p.textContent=j.taskId+' · '+j.inputUnits+' input units · '+j.maxOutputTokens+' output cap';row.append(head,p);
 const actions=document.createElement('div');actions.className='actions';function action(label,fn){const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.onclick=()=>{try{fn();note('');renderJobs();enable();}catch(e){note(e.message);}};actions.append(btn);}
 if(j.state==='owner_review'){action('Simulate approval',()=>{adapter.approve(j.id);bubble('Fixture owner','Simulated owner review approved. No model has been called.');});action('Simulate denial',()=>{adapter.deny(j.id);bubble('Fixture owner','Simulated job denied. No model was called.');});}
 if(j.state==='running'){action('Simulate completion',()=>{const r=adapter.complete(j.id);bubble('Fixture Qwen',r.content+'\nActual usage: unavailable. Private receipt: unavailable.');});action('Simulate cancel',()=>{adapter.cancel(j.id);bubble('Fixture owner','Simulated job cancelled.');});}
 if(actions.childNodes.length)row.append(actions);jobs.append(row);
}
}
$('mock-submit').onclick=()=>{try{if(mode==='local'){validate();if(!currentPlan)return;const p=currentPlan;adapter.submit(p);draft=null;bubble('You',p.packet.goal);bubble('Fixture coordinator','Text packet ready for simulated owner review. Route: '+p.model+'. No actual POST or model call.');$('goal').value='';closeReview();renderJobs();selectPanel('jobs',true);}else{showLayers();const l=currentLayer;bubble('You',l.goal);bubble('Workflow preview',l.roles.map(r=>r.tier+'. '+r.name+'\n'+r.scope).join('\n\n')+'\n\n'+l.status);$('goal').value='';closeReview();}enable();}catch(e){$('review-error').textContent=e.message;}};
$('reset').onclick=()=>{if(adapter.active())return;adapter.reset();draft=null;currentPlan=null;currentLayer=null;for(const msg of [...$('messages').querySelectorAll('.bubble')])msg.remove();$('hero').hidden=false;$('goal').value='';$('model').value='auto';model='auto';setMode('local');renderJobs();selectPanel('pool');$('header-thread').textContent='New conversation';$('thread-name').textContent='New conversation';};
$('nav-new').onclick=()=>{navDrawer(false);$('reset').click();};
$('panel-preview').onclick=()=>{$('layer-sample').click();sidebar(false);$('review').click();};
$('goal').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!$('review').disabled)$('review').click();}},{signal});
renderJobs();enable();
return ()=>{listeners.abort();adapter.reset();for(const el of root.querySelectorAll('button,input,textarea,select')){el.onclick=null;el.onchange=null;el.oninput=null;}if($('review-dialog').open)$('review-dialog').close();};
}
if(typeof module==='object'&&module.exports)module.exports={mountQwenPoolPreview};
else{
  globalThis.QPPreviewUI={mountQwenPoolPreview};
  const root=document.querySelector('[data-qp-workspace]');
  if(root)mountQwenPoolPreview(root,globalThis.QPPreviewLogic);
}

