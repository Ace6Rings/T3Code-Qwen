'use strict';
const vscode=require('vscode');
const crypto=require('node:crypto');
const B=require('./bridge');
const {html}=require('./view');
const Daily=require('./qwenpool-daily-ui');
const VIEW='t3local.chatView';
let active;
const RECOVERY='Open T3 Code QwenPool from the Start menu, wait for startup, then click Refresh. If startup fails, fix the desktop app before using this bridge.';
function validWindow(){return vscode.workspace.isTrusted&&!vscode.env.remoteName&&process.platform==='win32';}
function folders(){return (vscode.workspace.workspaceFolders||[]).filter(f=>f.uri.scheme==='file');}
function resolveWebviewView(view,context){
  view.webview.options={enableScripts:true,localResourceRoots:[]};
  view.webview.html=html(crypto.randomBytes(24).toString('base64url'));
  let project='',projectName='',threads=[],selected='',busy=false,closed=false,admissionUnknown=false,connectionReady=false;
  const swarmSent=new Set();
  const post=m=>{if(!closed)void view.webview.postMessage(m);};
  const available=id=>threads.some(t=>t.id===id);
  function projectFor(id){const row=threads.find(t=>t.id===id);if(!row)throw Error('Thread no longer belongs to the selected T3 project.');return row.projectId;}
  function canRun(){
    return !closed&&validWindow()&&!!project&&folders().some(f=>{
      try{return B.localFolder(f.uri.fsPath)===project;}catch{return false;}
    });
  }
  function showNoProject(text){
    post({type:'view',id:'',threads:[],messages:[],hasProject:false,blocked:true,status:text,meta:'',projectName:''});
  }
  async function chooseProject(explicit){
    if(!validWindow()){showNoProject('T3 requires a trusted local Windows workspace.');return false;}
    const local=folders();
    if(!local.length){showNoProject('Open a local project folder first.');return false;}
    if(local.length>1&&!explicit){showNoProject('Choose a workspace folder to begin.');return false;}
    const chosen=local.length===1?local[0]:await vscode.window.showQuickPick(local.map(f=>({label:f.name,description:f.uri.fsPath,folder:f})),{placeHolder:'Choose the existing T3-loaded project'});
    if(!chosen)return false;
    const folder=chosen.folder||chosen;
    const next=B.localFolder(folder.uri.fsPath);
    if(next!==project){
      if(admissionUnknown)throw Error('Previous admission is uncertain. Inspect T3 Code before reopening this view.');
      project=next;projectName=folder.name;threads=[];selected='';connectionReady=false;swarmSent.clear();
    }
    return canRun();
  }
  async function list(){
    if(!canRun())throw Error('Choose a trusted local workspace first.');
    threads=B.activeThreads(await B.run(B.command('list',project)));
    connectionReady=true;
    return threads;
  }
  async function present(id,includeList=false){
    if(!canRun()){showNoProject('Choose a trusted local workspace first.');return;}
    if(id&&!available(id)){
      post({type:'view',id:'',threads:includeList?threads:undefined,messages:[],hasProject:true,blocked:true,projectName,
        status:'Selected conversation is not in the current list. Refresh or choose a conversation.'});return;
    }
    selected=id;
    if(!id){post({type:'view',id:'',threads:includeList?threads:undefined,messages:[],hasProject:true,projectName,
      status:admissionUnknown?'Admission uncertain. Inspect T3 before reopening this bridge.':!connectionReady?RECOVERY:'New conversation uses the T3 project model.',meta:'',blocked:admissionUnknown||!connectionReady});return;}
    const info=B.transcript(await B.run(B.command('show',project,id)),id,projectFor(id));
    if(!canRun())return;
    post({type:'view',id,threads:includeList?threads:undefined,messages:info.messages,hasProject:true,projectName,
      status:admissionUnknown?'Admission uncertain. Inspect T3 before reopening this bridge.':info.waiting?'Waiting for input or approval in T3 Code.':B.canSend(info)?info.status+' · Ready':info.status+' · Refresh for updates',
      meta:info.provider+' / '+info.model,blocked:admissionUnknown||!connectionReady||!B.canSend(info)});
  }
  async function execute(m){
    if(closed||busy||!m||typeof m!=='object')return;
    const op=m.type;
    if(!['ready','refresh','select','open','send','chooseProject','new'].includes(op))return;
    busy=true;post({type:'state',busy:true});
    try{
      if(!validWindow()){showNoProject('T3 requires a trusted local Windows workspace.');return;}
      if(op==='ready'||op==='chooseProject'){
        if(!project||op==='chooseProject'){
          if(!await chooseProject(op==='chooseProject')){if(project&&canRun())await present(selected,true);return;}
        }
        await list();await present(selected,true);return;
      }
      if(!canRun()){showNoProject('Choose a trusted local workspace first.');return;}
      if(op==='open'){await B.run(B.command('app',project));post({type:'notice',text:'Opened project in T3 Code.'});}
      else if(op==='refresh'){await list();await present(selected,true);}
      else if(op==='new'){if(admissionUnknown)throw Error('Previous admission is uncertain. Inspect T3 Code before reopening.');await present('',true);}
      else if(op==='select'){
        const id=m.id;
        if(typeof id!=='string'||(id&&!available(id)))throw Error('Select a listed T3 conversation only.');
        await present(id);
      }else{
        if(admissionUnknown)throw Error('Previous admission is uncertain. Inspect T3 Code and reopen this bridge before another send.');
        if(!connectionReady)throw Error('Refresh the T3 connection before sending.');
        if(typeof m.id!=='string'||m.id!==selected||(selected&&!available(selected)))throw Error('Conversation selection changed. Refresh before sending.');
        const useSwarm=m.swarm===true&&!swarmSent.has(selected);
        const draft=B.prompt(m.text,false);
        let parent=null;
        if(useSwarm&&!selected){
          const parents=await B.currentParents();
          if(!parents.length)throw Error('No verified Sol/Astra parent is present in the local T3 model manifest. Open T3 Code and refresh its model roster first.');
          const choice=await vscode.window.showQuickPick(parents.map(p=>({label:p.model,description:p.provider,parent:p})),{placeHolder:'Choose the existing T3 parent model (verify its availability)'});
          if(!choice){post({type:'notice',text:'Not sent.'});return;}
          parent=choice.parent;
        }
        if(!canRun())return;
        if(selected){
          const info=B.transcript(await B.run(B.command('show',project,selected)),selected,projectFor(selected));
          if(useSwarm)B.parentChoice(info);
          if(!B.canSend(info))throw Error('This conversation is not confirmed idle. Use T3 Code for pending questions or busy work.');
        }
        // CLI project resolution may use a containing T3 project; explicit approval preserves the original boundary.
        const decision=await vscode.window.showInformationMessage('Send this prompt via the existing T3 project/provider? T3 resolves this workspace to its registered project, which may be an ancestor. Existing permissions and approval rules apply.',{modal:true},'Send');
        if(decision!=='Send'){post({type:'notice',text:'Not sent.'});return;}
        if(!canRun())return;
        if(selected){
          const latest=B.transcript(await B.run(B.command('show',project,selected)),selected,projectFor(selected));
          if(!B.canSend(latest))throw Error('T3 conversation state changed. Open T3 Code instead.');
        }
        if(parent&&!(await B.currentParents()).some(p=>p.provider===parent.provider&&p.model===parent.model))throw Error('Parent model roster changed. Refresh.');
        if(!canRun())return;
        const priorId=selected;
        // Mark uncertain before crossing the mutating CLI boundary. Never retry automatically.
        admissionUnknown=true;
        const result=await B.run(B.command(priorId?'send':'start',project,priorId,draft,useSwarm,parent));
        if(!result||typeof result!=='object')throw Error('Unexpected admission result; inspect T3 Code rather than resending.');
        const admittedId=B.threadId(result.threadId);
        if(priorId&&priorId!==admittedId)throw Error('Unexpected T3 conversation identity; inspect existing T3 rather than resending.');
        selected=admittedId;
        if(!priorId){const actualProject=B.threadId(result.projectId);if(threads.length&&threads.some(row=>row.projectId!==actualProject))throw Error('Unexpected T3 project identity. Inspect T3 before resending.');}
        admissionUnknown=false;
        if(useSwarm)swarmSent.add(selected);
        post({type:'notice',text:'Admitted by T3. Refresh for updates.',clear:true});
        await list();
        if(!available(selected)){post({type:'notice',text:'Admitted by T3; the conversation list has not caught up. Refresh, do not resend.',clear:true,block:true});return;}
        await present(selected,true);
      }
    }catch(e){
      // Failed read or admission remains blocked until explicit successful refresh/reconciliation.
      connectionReady=false;
      const message=e instanceof Error?e.message:'T3 bridge error.';
      post({type:'notice',text:admissionUnknown?message+' Inspect T3 before reopening or resending.':message+' '+RECOVERY,block:true});
    }
    finally{busy=false;post({type:'state',busy:false});}
  }
  const sub=view.webview.onDidReceiveMessage(m=>void execute(m));
  const ctl={execute,show:()=>view.show(false)};
  active=ctl;
  view.onDidDispose(()=>{closed=true;sub.dispose();if(active===ctl)active=undefined;});
  return ctl;
}
function activate(context){
  Daily.register(vscode,context);
  // Visible discovery only; activating the extension does not open a view, shell, model, or chat.
  if(validWindow()){
    const shortcut=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right,95);
    shortcut.text='$(comment-discussion) T3 Code';
    shortcut.tooltip='T3 Code: Chat in Current Project (opens the T3 sidebar)';
    shortcut.command='t3local.chat';
    context.subscriptions.push(shortcut);
    shortcut.show();
  }
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(VIEW,{resolveWebviewView(view){resolveWebviewView(view,context);}},
    {webviewOptions:{retainContextWhenHidden:true}}));
  context.subscriptions.push(vscode.commands.registerCommand('t3local.chat',()=>vscode.commands.executeCommand(VIEW+'.focus')));
  for(const [name,type] of [['new','new'],['refresh','refresh'],['open','open'],['chooseProject','chooseProject']]){
    context.subscriptions.push(vscode.commands.registerCommand('t3local.'+name,async()=>{
      if(!active){await vscode.commands.executeCommand(VIEW+'.focus');}
      if(active){active.show();await active.execute({type});}
    }));
  }
}
function deactivate(){active=undefined;}
module.exports={activate,deactivate,resolveWebviewView};


