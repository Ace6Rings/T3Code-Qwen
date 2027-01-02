'use strict';
// Optional explicitly-invoked text leaf UI; never used by the T3 chat transport.
const Q=require('./qwenpool-leaf.cjs');
const SECRET_ID='qwenpool.daily.localCaller.v1';
const MARKER_ID='qwenpool.daily.unresolvedAdmission.v1';
const URL='http://127.0.0.1:18769/v1/chat/completions';
const ACTIVE=Object.freeze({inputUnits:4096,outputTokens:192,contextTokens:65536});
const COMMANDS={
  configure:'t3local.qwenpool.configure',
  estimate:'t3local.qwenpool.estimate',
  submit:'t3local.qwenpool.submit',
  forget:'t3local.qwenpool.forget',
  acknowledge:'t3local.qwenpool.acknowledge'
};
function limitsConfig(limits){
  const config={version:1,url:URL,model:Q.MODEL,limits,timeoutMs:740000};
  Q.validateConfig(config);
  if(config.limits.outputTokens>ACTIVE.outputTokens)throw Error('Daily output cap is at most 192.');
  return config;
}
function selectedPacket(vscode,estimateOnly=false){
  const editor=vscode.window.activeTextEditor;
  if(!editor||!editor.selection||editor.selection.isEmpty!==false||!['file','untitled'].includes(editor.document.uri.scheme))throw Error('Select exactly one local JSON leaf packet in the editor.');
  const text=editor.document.getText(editor.selection);
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>32768||!text.trim())throw Error('Select one non-empty JSON packet under 32 KiB.');
  let packet;
  try{packet=JSON.parse(text);}catch{throw Error('Selected text must be valid JSON.');}
  return Q.validatePacket(packet,estimateOnly);
}
function safeStored(value){
  if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>8192)throw Error('Configure the owner-approved scoped caller first.');
  let state;
  try{state=JSON.parse(value);}catch{throw Error('Configure the owner-approved scoped caller again.');}
  if(!state||typeof state!=='object'||Array.isArray(state)||Object.keys(state).sort().join(',')!=='key,limits,version'||state.version!==1)throw Error('Configure the owner-approved scoped caller again.');
  const key=Q.approvedKey({QWENPOOL_CALLER_API_KEY:state.key});
  return {key,config:limitsConfig(state.limits)};
}
function register(vscode,context,options={}){
  const invoke=options.invoke||Q.run;
  const isWindows=options.isWindows||(()=>process.platform==='win32');
  let busy=false,unknown=true;
  // The only plaintext memento is a Boolean unresolved-admission guard; no credential or task data.
  try{unknown=context.globalState.get(MARKER_ID,false)===true;}catch{}
  function refreshUncertainty(){try{unknown=unknown||context.globalState.get(MARKER_ID,false)===true;}catch{unknown=true;}}
  async function persistUncertainty(value){
    if(value)unknown=true;
    try{await context.globalState.update(MARKER_ID,value);unknown=value;return true;}catch{unknown=true;return false;}
  }
  const allowed=()=>isWindows()&&vscode.workspace.isTrusted&&!vscode.env.remoteName;
  async function exclusive(fn){
    if(!allowed()){await vscode.window.showWarningMessage('QwenPool caller requires a trusted local Windows workspace.');return;}
    if(busy){await vscode.window.showWarningMessage('One QwenPool caller action is already active.');return;}
    busy=true;
    try{refreshUncertainty();await fn();}
    catch(e){const msg=e instanceof Error&&['Select exactly one local JSON leaf packet in the editor.','Select one non-empty JSON packet under 32 KiB.','Selected text must be valid JSON.','Configure the owner-approved scoped caller first.','Configure the owner-approved scoped caller again.','Daily output cap is at most 192.'].includes(e.message)?e.message:Q.publicError(e).message;await vscode.window.showErrorMessage(msg);}
    finally{busy=false;}
  }
  function add(id,fn){context.subscriptions.push(vscode.commands.registerCommand(id,()=>exclusive(fn)));}
  async function number(prompt,max,defaultValue){
    const answer=await vscode.window.showInputBox({prompt,value:String(defaultValue),ignoreFocusOut:true,
      validateInput:v=>/^[1-9][0-9]{0,5}$/.test(v)&&Number(v)<=max?undefined:'Enter a positive integer within the verified limit.'});
    if(answer===undefined)return undefined;
    if(!/^[1-9][0-9]{0,5}$/.test(answer)||Number(answer)>max)throw Error('Invalid limit.');
    return Number(answer);
  }
  add(COMMANDS.configure,async()=>{
    if(unknown){await vscode.window.showWarningMessage('A previous admission is uncertain. Check the owner job records and acknowledge before changing this caller.');return;}
    const approve=await vscode.window.showInformationMessage('Legacy scoped pilot only (not the general QwenPool API). Configure only the explicitly owner-started, independently verified historical daily coordinator at its fixed local address, using its distinct scoped key. The key stays in VS Code SecretStorage and is not shared with T3 or placed in settings, files, prompts, or commands.',{modal:true},'I verified the owner coordinator');
    if(approve!=='I verified the owner coordinator'||!allowed())return;
    const inputUnits=await number('Verified per-key input budget in conservative units (max 4096)',ACTIVE.inputUnits,ACTIVE.inputUnits);if(inputUnits===undefined)return;
    const outputTokens=await number('Verified per-key output token cap (max 192 for daily qualification)',ACTIVE.outputTokens,ACTIVE.outputTokens);if(outputTokens===undefined)return;
    const contextTokens=await number('Verified native context token cap (max 65536)',ACTIVE.contextTokens,ACTIVE.contextTokens);if(contextTokens===undefined)return;
    const limits={inputUnits,outputTokens,contextTokens};limitsConfig(limits);
    if(!allowed())return;
    const keyInput=await vscode.window.showInputBox({prompt:'Paste the existing owner-approved scoped QwenPool caller key (not the native model key)',password:true,ignoreFocusOut:true,
      validateInput:v=>{try{Q.approvedKey({QWENPOOL_CALLER_API_KEY:v});return undefined;}catch{return 'Enter the existing scoped caller key.';}}});
    if(keyInput===undefined||!allowed())return;
    const key=Q.approvedKey({QWENPOOL_CALLER_API_KEY:keyInput});
    // Store the binding atomically as one encrypted secret record; no settings or plaintext state store.
    await context.secrets.store(SECRET_ID,JSON.stringify({version:1,key,limits}));
    await vscode.window.showInformationMessage('Scoped caller saved in VS Code SecretStorage. No request was made; this does not configure T3.');
  });
  add(COMMANDS.estimate,async()=>{
    const packet=selectedPacket(vscode,true);
    const estimate=Q.plan(packet,undefined,true);
    await vscode.window.showInformationMessage('QwenPool local estimate: '+estimate.measuredInputUnits+' conservative input units (not tokenizer count). No request or credential access.');
  });
  add(COMMANDS.submit,async()=>{
    if(unknown){await vscode.window.showWarningMessage('A previous admission is uncertain. Check the owner job records and acknowledge before another submission.');return;}
    const packet=selectedPacket(vscode,false);
    const state=safeStored(await context.secrets.get(SECRET_ID));
    const plan=Q.plan(packet,state.config);
    const approve=await vscode.window.showInformationMessage('Submit this explicitly selected text-only task '+packet.taskId+' to the owner-verified legacy scoped pilot (not the general QwenPool API)? Measured input '+plan.measured+' units; caller output cap '+packet.maxOutputTokens+' tokens. The owner still approves each job. No files or direct inference fallback.',{modal:true},'Submit one leaf');
    if(approve!=='Submit one leaf'||!allowed())return;
    // Never read the editor selection again after approval. Submit only the validated packet frozen above.
    refreshUncertainty();
    if(unknown){await vscode.window.showWarningMessage('An unresolved admission was recorded. Check owner records before submitting.');return;}
    if(!await persistUncertainty(true)){
      await vscode.window.showErrorMessage('Could not persist the unresolved-admission guard. Nothing was submitted.');
      return;
    }
    let output;
    try{
      const result=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'QwenPool: waiting for owner review and completion',cancellable:false},()=>invoke(packet,state.config,state.key));
      output=JSON.stringify(result,null,2);
      if(typeof output!=='string'||output.includes(state.key))throw Error('Invalid result.');
    }catch(e){
      const err=Q.publicError(e);
      // Only a recognized pre-admission rejection permits durable clear without owner reconciliation.
      const known=!err.admissionUnknown&&['credential_in_packet','credential_missing','invalid_limit','invalid_packet','invalid_input','underestimated_input','limit_exceeded','input_too_large'].includes(err.code);
      if(known)await persistUncertainty(false);
      await vscode.window.showErrorMessage(err.message+(unknown?' Check the owner records before another submission.':''));
      return;
    }
    // Show the result before clearing: a display failure or crash must preserve the admission block.
    try{
      const doc=await vscode.workspace.openTextDocument({language:'json',content:output});
      await vscode.window.showTextDocument(doc);
    }catch{
      await vscode.window.showErrorMessage('Completion returned, but the candidate could not be displayed. Check the owner records; do not resend.');
      return;
    }
    if(!await persistUncertainty(false))await vscode.window.showWarningMessage('Completion displayed, but the unresolved-admission guard could not be cleared. Check owner records before another job.');
  });
  add(COMMANDS.acknowledge,async()=>{
    if(!unknown){await vscode.window.showInformationMessage('No unresolved local admission marker is present.');return;}
    const agree=await vscode.window.showInformationMessage('Only clear this block after manually checking the owner coordinator job records, determining whether the previous request was admitted, and reconciling it. Clearing the block does not cancel or replay anything.',{modal:true},'I checked the records');
    if(agree==='I checked the records'){if(await persistUncertainty(false))await vscode.window.showInformationMessage('Local uncertain-admission block cleared. Nothing was submitted.');else await vscode.window.showErrorMessage('Could not clear the persisted admission marker. No request was made.');}
  });
  add(COMMANDS.forget,async()=>{
    if(unknown){await vscode.window.showWarningMessage('Check owner job records and acknowledge the uncertain admission first.');return;}
    const agree=await vscode.window.showInformationMessage('Forget the scoped caller credential stored locally by this extension? This does not revoke the actual QwenPool key. Revoke it separately in the owner controls.',{modal:true},'Forget local credential');
    if(agree!=='Forget local credential')return;
    await context.secrets.delete(SECRET_ID);
    await vscode.window.showInformationMessage('Local credential forgotten. No server action was performed.');
  });
}
module.exports={SECRET_ID,MARKER_ID,URL,ACTIVE,COMMANDS,limitsConfig,selectedPacket,safeStored,register};


