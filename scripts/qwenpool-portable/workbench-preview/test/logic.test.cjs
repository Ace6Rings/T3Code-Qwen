// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings (AI-assisted development)
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const L=require('../logic');
const source=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8').replace(/\r\n?/g,'\n');
const sample={...L.SAMPLE};
test('Auto deterministic only eligible local Swift IQ3, no implicit fallback',()=>{
  assert.equal(L.route('auto','local'),L.MODEL);assert.equal(L.route(L.MODEL,'local'),L.MODEL);
  for(const model of ['qwenpool/swift-iq4','qwenpool/glimmer','unknown'])assert.throws(()=>L.route(model,'local'));
  assert.throws(()=>L.route('auto','layered'));
});
test('pure private coordinator body contract only; no key or live transport',()=>{
  const p=L.plan(sample);
  assert.equal(p.endpointContract,'http://127.0.0.1:18769/v1/chat/completions');
  assert.equal(p.fixtureOnly,true);assert.equal(p.body.model,L.MODEL);assert.equal(p.body.stream,false);assert.equal(p.body.max_tokens,128);
  assert.deepEqual(Object.keys(p.body).sort(),['max_tokens','messages','model','stream']);
  assert.deepEqual(Object.keys(p.body.messages[0]).sort(),['content','role']);
  assert.equal(p.body.messages[0].role,'user');
  assert.equal(p.measured,32+Buffer.byteLength(p.body.messages[0].content,'utf8')+16);
});
test('UTF8 estimate, max192/4096, context caps and no arbitrary extra fields',()=>{
  const p=L.plan({...sample,goal:'中文'});
  assert.equal(p.measured,32+Buffer.byteLength(p.body.messages[0].content,'utf8')+16);
  for(const bad of [{maxOutputTokens:193},{maxOutputTokens:0},{contextTokens:65537},{contextTokens:10},{inputEstimate:1},{files:['private']},{scope:''},{contract:'中'.repeat(2000)}])assert.throws(()=>L.plan({...sample,...bad}));
});
test('three-tier hybrid and two-tier local parent diagrams are preview only',()=>{
  const three=L.layered('hybrid','Fixture goal'),two=L.layered('local-parent','Fixture goal');
  assert.equal(three.roles.length,3);assert.equal(two.roles.length,2);
  assert.equal(three.fixtureOnly,true);assert.equal(two.fixtureOnly,true);
  assert.match(two.roles[0].model,/not qualified/);assert.match(three.status,/no parent/);
  assert.throws(()=>L.layered('unknown','Goal'));
});
test('mock one active job, owner review transitions and incomplete actual qualification',()=>{
  const a=L.makeMockAdapter(),p=L.plan(sample);
  const j=a.submit(p);assert.equal(j.state,'owner_review');assert.equal(j.fixtureOnly,true);
  assert.throws(()=>a.submit(p));assert.throws(()=>a.complete(j.id));
  assert.equal(a.approve(j.id).state,'running');assert.throws(()=>a.deny(j.id));
  const r=a.complete(j.id);assert.equal(r.state,'candidate');assert.equal(r.usage,null);assert.equal(r.receipt,null);
  assert.equal(r.requiresIndependentAcceptance,true);assert.equal(a.active(),null);
  const next=a.submit(p);assert.equal(a.deny(next.id).state,'denied');assert.equal(a.active(),null);
});
test('no arbitrary peer/mock dispatch or implicit job from layered diagram',()=>{
  const a=L.makeMockAdapter();assert.throws(()=>a.submit(L.layered('hybrid','Fixture goal')));
  assert.throws(()=>a.submit({...L.plan(sample),endpointContract:'http://remote'}));
  assert.equal(a.list().length,0);
});
test('static package has hash-bound inline scripts, connect-src none, no storage/API/upload code',()=>{
 const html=source('index.html'), css=source('style.css'),logic=source('logic.js'),app=source('app.js');
 const hash=s=>"'sha256-"+crypto.createHash('sha256').update(s,'utf8').digest('base64')+"'";
 assert.match(html,/connect-src 'none'/);
 for(const s of [css,logic,app])assert.ok(html.includes(hash(s)));
 assert.doesNotMatch(logic+app,/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\s*[.(]/);
 assert.doesNotMatch(html,/<input[^>]+type=["']file|<input[^>]+type=["']password|<script[^>]+src=|<link[^>]+href=/i);
 assert.doesNotMatch(app,/innerHTML|insertAdjacentHTML|eval\(/);
 assert.doesNotThrow(()=>new vm.Script(app));assert.doesNotThrow(()=>new vm.Script(logic));
});
test('browser packet content format matches reviewed daily helper with same explicit packet',()=>{ 
  const p=L.plan(sample);assert.ok(p.body.messages[0].content.startsWith('You are a bounded text-only QwenPool leaf.'));
  assert.match(p.body.messages[0].content,/TASK fixture-leaf-01 \| base synthetic-example-v1/);
  assert.match(p.body.messages[0].content,/Acceptance: Parent independently verifies/);
});

