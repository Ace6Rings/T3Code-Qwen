/** Pure, caller-controlled budget ledger. Not dispatch/cancellation/auth authority. */
export type Effort="off"|"low"|"medium"|"high"|"xhigh";
export type Phase="initial"|"repair";
export type State="READY"|"ACTIVE"|"AWAIT_VERIFY"|"REPAIR_READY"|"ACCEPTED"|"STOPPED"|"ESCALATE";
export interface Limits {maxCalls:number;maxOutput:number;maxWallMs:number;perCallOutput:number;
 repairCalls:number;repairOutput:number;repairWallMs:number;directParentTokens:number}
export interface Contract {id:string;generation:string;classification:"mechanical"|"reasoning-required";
 selection:"auto"|Effort;limits:Limits;startedMs:number}
export interface Lease {readonly leafId:string;readonly generation:string;readonly seq:number;readonly phase:Phase;
 readonly effort:Effort;readonly maxCompletionTokens:number;readonly deadlineMs:number;readonly issuedMs:number}
export type Usage={kind:"actual";outputTokens:number}|{kind:"unknown"};
export interface Completion {lease:Lease;completedMs:number;usage:Usage;
 result:"complete"|"partial"|"malformed"|"failed";artifacts:number;artifactSha?:string}
export interface Verification {artifactSha:string;status:"accepted"|"repairable"|"fatal";
 evidenceSha:string;expectedRepairParentTokens:number}
export class BudgetError extends Error{readonly code:string;constructor(code:string){super(code);this.name="BudgetError";this.code=code}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new BudgetError(code)}
function n(x:unknown,max:number,min=0):asserts x is number{req(Number.isSafeInteger(x)&&Number(x)>=min&&Number(x)<=max)}
function sha(x:unknown){req(typeof x==="string"&&x.length===64&&/^[0-9a-f]+$/.test(x))}
const CAP=1_000_000,TIME=86_400_000,MAX_TS=Number.MAX_SAFE_INTEGER-TIME;
function limits(l:Limits){n(l.maxCalls,64,1);n(l.maxOutput,CAP,1);n(l.maxWallMs,TIME,1);n(l.perCallOutput,CAP,1);
 n(l.repairCalls,1);n(l.repairOutput,CAP);n(l.repairWallMs,TIME);n(l.directParentTokens,CAP,1);
 req(l.repairCalls<l.maxCalls&&l.repairOutput<l.maxOutput&&l.repairWallMs<l.maxWallMs&&l.perCallOutput<=l.maxOutput,"limits");
 req(l.repairCalls===0?l.repairOutput===0&&l.repairWallMs===0:l.repairOutput>0&&l.repairWallMs>0,"limits")}
export class LeafBudget {
 readonly contract:Readonly<Contract>;
 #state:State="READY";#phase:Phase="initial";#reason="";#clock:number;
 #active:Lease|null=null;#calls=0;#output=0;#unknown=0;#artifacts=0;
 #repairCalls=0;#repairOutput=0;#repairStart:number|null=null;#parent=0;#artifact:string|null=null;
 #partialCalls=0;
 constructor(c:Contract){
  req(typeof c.id==="string"&&c.id.length<=80&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(c.id)&&!/[\r\n]/.test(c.id));sha(c.generation);
  n(c.startedMs,MAX_TS);limits(c.limits);
  req(c.classification==="mechanical"||c.classification==="reasoning-required");
  req(["auto","off","low","medium","high","xhigh"].includes(c.selection));
  const l=c.limits;
  this.contract=Object.freeze({id:c.id,generation:c.generation,classification:c.classification,selection:c.selection,
   startedMs:c.startedMs,limits:Object.freeze({maxCalls:l.maxCalls,maxOutput:l.maxOutput,maxWallMs:l.maxWallMs,
    perCallOutput:l.perCallOutput,repairCalls:l.repairCalls,repairOutput:l.repairOutput,repairWallMs:l.repairWallMs,
    directParentTokens:l.directParentTokens})});this.#clock=c.startedMs;Object.freeze(this);
 }
 #at(now:number){n(now,MAX_TS+TIME);req(now>=this.#clock,"time");this.#clock=now}
 #end(state:"STOPPED"|"ESCALATE",reason:string){this.#state=state;this.#reason=reason}
 #deadline(){const c=this.contract,l=c.limits;
  return this.#phase==="initial"?c.startedMs+l.maxWallMs-l.repairWallMs:
   Math.min(c.startedMs+l.maxWallMs,this.#repairStart!+l.repairWallMs)}
 #remaining(){const l=this.contract.limits;return this.#phase==="initial"?
  {calls:l.maxCalls-l.repairCalls-this.#calls,output:l.maxOutput-l.repairOutput-this.#output}:
  {calls:Math.min(l.repairCalls-this.#repairCalls,l.maxCalls-this.#calls),output:Math.min(l.repairOutput-this.#repairOutput,l.maxOutput-this.#output)}}
 #terminal(){return ["STOPPED","ESCALATE","ACCEPTED"].includes(this.#state)}
 recordParentTokens(actual:number,now:number){n(actual,CAP);req(!this.#terminal(),"terminal");this.#at(now);
  this.#parent+=actual;if(this.#parent>=this.contract.limits.directParentTokens)this.#end("ESCALATE","parent-cost")}
 /** In-process lease identity only; durable gate/engine drain external. */
 issue(now:number):Lease|null{
  req(this.#state==="READY"||this.#state==="REPAIR_READY","state");req(!this.#active,"active");
  this.#at(now);const l=this.contract.limits,r=this.#remaining(),deadline=this.#deadline();
  if(now>=deadline||r.calls<=0||r.output<=0){this.#end("ESCALATE","budget");return null}
  const selected=this.contract.selection;
  const effort=selected==="auto"?(this.#phase==="repair"?"low":this.contract.classification==="mechanical"?"off":"low"):selected;
  const lease=Object.freeze({leafId:this.contract.id,generation:this.contract.generation,seq:++this.#calls,
   phase:this.#phase,effort,maxCompletionTokens:Math.min(l.perCallOutput,r.output),deadlineMs:deadline,issuedMs:now});
  if(this.#phase==="repair")this.#repairCalls++;
  this.#active=lease;this.#state="ACTIVE";return lease;
 }
 complete(r:Completion,observedMs:number){
  req(r.lease===this.#active&&this.#active!==null,"lease");n(r.completedMs,MAX_TS+TIME);
  req(r.completedMs>=r.lease.issuedMs&&r.completedMs<=observedMs,"time");
  req(["complete","partial","malformed","failed"].includes(r.result));n(r.artifacts,1);
  if(r.result==="complete"){req(r.artifacts===1);sha(r.artifactSha)}
  else req(r.artifacts===0&&r.artifactSha===undefined);
  if(r.usage.kind==="actual")n(r.usage.outputTokens,CAP);else req(r.usage.kind==="unknown");
  this.#at(observedMs);const terminal=this.#terminal();this.#active=null;
  if(r.usage.kind==="unknown"){this.#unknown++;if(!terminal)this.#end("ESCALATE","usage-unknown");return}
  const out=r.usage.outputTokens;this.#output+=out;if(r.lease.phase==="repair")this.#repairOutput+=out;
  if(r.result==="complete")this.#artifacts++;else if(r.result==="partial")this.#partialCalls++;
  if(terminal)return; // late drain may account actual tokens but never revive/apply.
  if(out>r.lease.maxCompletionTokens||observedMs>=r.lease.deadlineMs){this.#end("ESCALATE","receipt-over-budget");return}
  if(r.result==="complete"){this.#artifact=r.artifactSha!;this.#state="AWAIT_VERIFY";return}
  if(r.result==="partial"){
   const rem=this.#remaining();
   if(rem.calls>0&&rem.output>0){this.#state=this.#phase==="initial"?"READY":"REPAIR_READY";return}
   this.#end("ESCALATE","partial-budget");return
  }
  this.#end("ESCALATE",r.result);
 }
 verify(v:Verification,now:number){
  req(this.#state==="AWAIT_VERIFY"&&v.artifactSha===this.#artifact,"artifact");sha(v.evidenceSha);
  req(["accepted","repairable","fatal"].includes(v.status));n(v.expectedRepairParentTokens,CAP);
  this.#at(now);
  if(now>=this.#deadline()){this.#end("ESCALATE","verification-wall");return}
  if(v.status==="accepted"){this.#state="ACCEPTED";return}
  if(v.status==="fatal"||this.#phase==="repair"||this.contract.limits.repairCalls===0){this.#end("ESCALATE","verification");return}
  if(this.#parent+v.expectedRepairParentTokens>=this.contract.limits.directParentTokens){this.#end("ESCALATE","parent-cost");return}
  this.#phase="repair";this.#repairStart=now;this.#artifact=null;this.#state="REPAIR_READY";
 }
 stop(now:number){this.#at(now);if(!this.#terminal())this.#end("STOPPED","user-stop")}
 tick(now:number){this.#at(now);if(!this.#terminal()&&now>=this.#deadline())this.#end("ESCALATE","wall")}
 summary(){return Object.freeze({state:this.#state,reason:this.#reason,phase:this.#phase,
  actualOutputTokens:this.#output,unknownUsageCalls:this.#unknown,outputCoverage:this.#unknown?"partial":this.#active?"pending":"complete",
  parentActualTokens:this.#parent,callsIssued:this.#calls,completedArtifacts:this.#artifacts,
  partialCalls:this.#partialCalls,repairCalls:this.#repairCalls,needsDrain:this.#active!==null,elapsedMs:this.#clock-this.contract.startedMs,
  acceptedArtifactSha:this.#state==="ACCEPTED"?this.#artifact:null})}
}
