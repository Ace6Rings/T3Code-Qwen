'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const manifest=require('../package.json');
const {html}=require('../view');
const B=require('../bridge');
const SOURCE=fs.readFileSync(path.join(__dirname,'../extension.js'),'utf8');
const A='C:\\Users\\JJ\\GDS', C='D:\\JJ\\Other';
const makeFolder=(name,fsPath)=>({name,uri:{scheme:'file',fsPath}});
function harness({workspace=[makeFolder('GDS',A)],trusted=true,remoteName,threads=[],threadResult,admissionError=false,offline=false}={}){
  const posts=[],calls=[],commands=new Map(),registrations=[],statusbar=[],context={subscriptions:[]};
  const fakeVscode={
    workspace:{isTrusted:trusted,workspaceFolders:workspace},
    env:{remoteName},
    StatusBarAlignment:{Right:2},
    window:{createStatusBarItem(alignment,priority){const row={alignment,priority,show(){row.shown=true;},dispose(){}};statusbar.push(row);return row;},registerWebviewViewProvider(id,p,options){registrations.push({id,p,options});return {dispose(){}};},
      showQuickPick:async options=>options[0],
      showInformationMessage:async()=> 'Send'},
    commands:{registerCommand(id,fn){commands.set(id,fn);return {dispose(){}};},executeCommand:async id=>calls.push({focus:id})},
  };
  const fakeBridge={...B,currentParents:async()=>[{provider:'codex',model:'gpt-6.2-sol'}],run:async spec=>{
    calls.push(spec);
    if(spec.args[1]==='list'){if(offline)throw Error('Backend unavailable');return threads;}
    if(spec.args[1]==='show')return threadResult||{thread:{threadId:spec.args.at(-1),projectId:'project-one',status:'completed',pendingRequestCount:0,providerInstanceId:'codex',model:'gpt-6.2-sol'},messages:[{role:'assistant',text:'<img src=bad onerror=bad>'}]};
    if(spec.args[1]==='start'||spec.args[1]==='send'){if(admissionError)throw Error('uncertain');if(spec.args[1]==='start')threads.push({threadId:'new-id',projectId:'project-one',title:'New',status:'completed',providerInstanceId:'codex',model:'gpt-6.2-sol'});return {threadId:spec.args[1]==='send'?spec.args.at(-2):'new-id',projectId:'project-one'};}
    if(spec.args[0]==='app')return null;
    throw Error('unexpected op');
  }};
  const module={exports:{}};
  vm.runInNewContext(SOURCE,{module,exports:module.exports,require:n=>n==='vscode'?fakeVscode:n==='./bridge'?fakeBridge:n==='./view'?{html}:n==='./qwenpool-daily-ui'?{register(){}}:n==='node:crypto'?require(n):(()=>{throw Error('unexpected dependency');})(),process:{platform:'win32'}},{filename:'extension.js'});
  let subfn,disposeFn;
  const view={webview:{postMessage:async m=>{posts.push(m);},onDidReceiveMessage(fn){subfn=fn;return {dispose(){subfn=null;}};}},
    show(){},onDidDispose(fn){disposeFn=fn;}};
  const ext=module.exports;
  return {ext,context,fakeVscode,view,posts,calls,commands,registrations,statusbar,setOffline:value=>{offline=value;},get ctl(){return ext.resolveWebviewView(view,context);},dispose:()=>disposeFn(),hasListener:()=>!!subfn};
}
test('native secondary sidebar contribution (not an editor webview panel)',()=>{
  assert.equal(manifest.version,'0.1.5');assert.equal(manifest.engines.vscode,'^1.106.0');
  assert.equal(manifest.contributes.viewsContainers.secondarySidebar[0].id,'t3local-container');
  assert.equal(manifest.contributes.views['t3local-container'][0].type,'webview');
  assert.equal(manifest.contributes.views['t3local-container'][0].id,'t3local.chatView');
  assert.ok(manifest.activationEvents.includes('onView:t3local.chatView'));
  assert.ok(manifest.activationEvents.includes('onStartupFinished'));
  assert.ok(!SOURCE.includes('createWebviewPanel'));
  assert.ok(manifest.contributes.commands.filter(c=>c.command.startsWith('t3local.qwenpool.')).every(c=>c.title.startsWith('QwenPool Scoped Pilot:')));
  assert.ok(manifest.contributes.menus['view/title'].every(c=>!c.command.startsWith('t3local.qwenpool.')));
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported,false);
});
test('theme-native soft chat UI, no external resource or executable model markup',()=>{
  const nonce='abcdefghijklmnop12345';
  const page=html(nonce);
  assert.match(page,/default-src 'none'; style-src 'nonce-abcdefghijklmnop12345'; script-src 'nonce-abcdefghijklmnop12345'/);
  assert.match(page,/--vscode-sideBar-background/);assert.match(page,/border-radius:8px/);
  assert.match(page,/#messages\{flex:1;min-height:0;overflow:auto/);
  assert.match(page,/id="retry"/);assert.match(page,/type:'refresh'/);
  assert.match(page,/type="checkbox"/);assert.doesNotMatch(page,/type="checkbox" checked/);
  assert.match(page,/content\.textContent=msg\.text/);
  assert.doesNotMatch(page,/innerHTML|eval\(|fetch\(|WebSocket\(|https?:\/\/|<script[^>]+src=|<link[^>]+href=/);
  const script=page.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(()=>new vm.Script(script));
  assert.throws(()=>html('"><script>'));
});
test('extension registers native webview and official focus command',async()=>{
  const h=harness();h.ext.activate(h.context);
  assert.equal(h.registrations[0].id,'t3local.chatView');
  assert.equal(h.statusbar.length,1);assert.equal(h.statusbar[0].command,'t3local.chat');assert.equal(h.statusbar[0].shown,true);assert.equal(h.calls.length,0);
  assert.equal(h.registrations[0].options.webviewOptions.retainContextWhenHidden,true);
  await h.commands.get('t3local.chat')();
  assert.equal(h.calls[0].focus,'t3local.chatView.focus');
});
test('trusted exact single workspace opens read-only list on ready',async()=>{
  const h=harness();const ctl=h.ctl;await ctl.execute({type:'ready'});
  assert.equal(h.view.webview.options.enableScripts,true);
  assert.equal(h.view.webview.options.localResourceRoots.length,0);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].args[1],'list');assert.equal(h.calls[0].cwd,A);
  const view=h.posts.find(m=>m.type==='view');assert.equal(view.projectName,'GDS');assert.equal(view.hasProject,true);assert.equal(view.blocked,false);
});
test('multiple folders require explicit choice; remote/untrusted windows make no CLI calls',async()=>{
  const h=harness({workspace:[makeFolder('GDS',A),makeFolder('Other',C)]});const ctl=h.ctl;
  await ctl.execute({type:'ready'});assert.equal(h.calls.length,0);
  assert.equal(h.posts.find(m=>m.type==='view').hasProject,false);
  await ctl.execute({type:'chooseProject'});assert.equal(h.calls.length,1);assert.equal(h.calls[0].cwd,A);
  for(const options of [{trusted:false},{remoteName:'ssh-remote'}]){
    const a=harness(options);await a.ctl.execute({type:'ready'});assert.equal(a.calls.length,0);
  }
});
test('existing terminal thread renders plaintext and sends once; toolbar New creates nothing',async()=>{
  const h=harness({threads:[{threadId:'id',projectId:'project-one',title:'Test',status:'completed',providerInstanceId:'codex',model:'gpt-6.2-sol'}]});
  const ctl=h.ctl;await ctl.execute({type:'ready'});await ctl.execute({type:'select',id:'id'});
  assert.equal(h.posts.filter(m=>m.type==='view').at(-1).messages[0].text,'<img src=bad onerror=bad>');
  await Promise.all([ctl.execute({type:'send',id:'id',text:'real user text'}),ctl.execute({type:'send',id:'id',text:'duplicate'})]);
  assert.equal(h.calls.filter(c=>c.args[1]==='send').length,1);
  await ctl.execute({type:'new'});
  assert.equal(h.calls.filter(c=>c.args[1]==='start').length,0);
  assert.equal(h.posts.filter(m=>m.type==='view').at(-1).id,'');
});
test('removed workspace, disposed view and uncertain admission cannot submit another job',async()=>{
  const h=harness({admissionError:true});const ctl=h.ctl;await ctl.execute({type:'ready'});
  await ctl.execute({type:'send',id:'',text:'test'});
  await ctl.execute({type:'send',id:'',text:'do not resend'});
  assert.equal(h.calls.filter(c=>c.args[1]==='start').length,1);
  assert.ok(h.posts.some(m=>m.type==='notice'&&m.block===true));
  h.fakeVscode.workspace.workspaceFolders=[];await ctl.execute({type:'refresh'});
  assert.equal(h.posts.filter(m=>m.type==='view').at(-1).hasProject,false);
  h.dispose();assert.equal(h.hasListener(),false);
  const n=h.calls.length;await ctl.execute({type:'ready'});assert.equal(h.calls.length,n);
});
test('swarm opt-in uses manifest parent; repeated followup does not duplicate prefix',async()=>{
  const h=harness();const ctl=h.ctl;await ctl.execute({type:'ready'});
  await ctl.execute({type:'send',id:'',text:'make changes',swarm:true});
  const start=h.calls.find(c=>c.args[1]==='start');
  assert.equal(start.stdin,B.SWARM_PREFIX+'make changes');
  assert.ok(start.args.includes('gpt-6.2-sol'));
  await ctl.execute({type:'send',id:'new-id',text:'follow up',swarm:true});
  const send=h.calls.find(c=>c.args[1]==='send');assert.equal(send.stdin,'follow up');
});




test('offline/read error blocks sends and supplies explicit desktop and refresh guidance',async()=>{
 const h=harness({offline:true});const ctl=h.ctl;await ctl.execute({type:'ready'});
 const notices=h.posts.filter(m=>m.type==='notice');assert.equal(notices.at(-1).block,true);assert.match(notices.at(-1).text,/Start menu.*Refresh/);
 await ctl.execute({type:'send',id:'',text:'not ready'});assert.equal(h.calls.filter(c=>c.args?.[1]==='start').length,0);
 h.setOffline(false);await ctl.execute({type:'refresh'});assert.equal(h.posts.filter(m=>m.type==='view').at(-1).blocked,false);await ctl.execute({type:'send',id:'',text:'now ready'});assert.equal(h.calls.filter(c=>c.args?.[1]==='start').length,1);
});
test('startup activation never advertises local runtime to untrusted or remote workspaces',()=>{
 for(const h of [harness({trusted:false}),harness({remoteName:'ssh-remote'})]){h.ext.activate(h.context);assert.equal(h.statusbar.length,0);assert.equal(h.calls.length,0);}
});

test('native view containers satisfy VS Code identifier schema and every view has a registered container',()=>{
 const contributions=manifest.contributes;
 const all=Object.values(contributions.viewsContainers).flat();
 assert.ok(all.length>0);
 const ids=new Set();
 for(const entry of all){assert.match(entry.id,/^[A-Za-z0-9_-]+$/);assert.ok(!ids.has(entry.id));ids.add(entry.id);}
 assert.ok(ids.has('t3local-container'));
 assert.ok(Object.keys(contributions.views).every(key=>ids.has(key)));
 assert.equal(contributions.viewsContainers.secondarySidebar[0].id,'t3local-container');
 assert.equal(contributions.views['t3local-container'][0].id,'t3local.chatView');
});
