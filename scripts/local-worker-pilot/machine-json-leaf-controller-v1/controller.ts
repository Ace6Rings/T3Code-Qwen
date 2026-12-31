/** Source-only, one-attempt machine JSON admission and advisory STOP controller. */
import { createHash } from "node:crypto";
import { types } from "node:util";
import { Guard, LIMITS, type Observation } from "../stream-json-guard-ts-v1/streamGuard.ts";
const FIELDS=["assignmentId","sessionId","turnId","messageId","attemptId","engineGeneration","backendRequestId"] as const;
export type Binding=Readonly<Record<typeof FIELDS[number],string>>;
type StopIntent=Readonly<{kind:"STOP_INTENT";binding:Binding;seq:number;reason:NonNullable<Observation["reason"]>;advisory_only:true}>;
type Evidence=Readonly<{binding:Binding;seq:number;kind:"visible_delta"|"terminal";digest:string}>;
export type DrainReceipt=Readonly<{binding:Binding;evidence_sha:string;physical_released:true}>;
export interface TrustedAdapter {
  /** Independently verifies current exact event identity, visible-only provenance, and digest. */
  verifyEvent(e:Evidence):boolean;
  /** Independently verifies current authorization to request a STOP of this exact attempt. */
  mayRequestStop(intent:StopIntent):boolean;
  /** Independently verifies physical backend release (not HTTP/SSE terminal or idle gauge). */
  verifyPhysicalDrain(receipt:DrainReceipt):boolean;
}
export type Config=Readonly<{optIn:false}>|Readonly<{optIn:true;lane:"raw-machine-json";binding:Binding}>;
type Status="BYPASS"|"RECEIVING"|"REJECTED"|"SYNTAX_ONLY";
type Result=Readonly<{state:Status;reason:string|null;stopEligible:boolean;drainObserved:boolean;
  parentSubmission:"EXISTING_POLICY"|"BLOCK";advisory_only:true}>;
const ID=/^[A-Za-z0-9_-]{1,128}$/;
const HASH=/^[0-9a-f]{64}$/;
const MAX_EVENTS=65536;
const typed=Object.getPrototypeOf(Uint8Array.prototype);
const byteLength=Object.getOwnPropertyDescriptor(typed,"byteLength")!.get!;
const bufferOf=Object.getOwnPropertyDescriptor(typed,"buffer")!.get!;
const sha=(x:Uint8Array|string)=>createHash("sha256").update(x).digest("hex");
function plain(value:unknown, keys:readonly string[]):value is Record<string,unknown> {
  if(typeof value!=="object"||value===null||types.isProxy(value))return false;
  const proto=Object.getPrototypeOf(value);
  if(proto!==null&&proto!==Object.prototype)return false;
  const desc=Object.getOwnPropertyDescriptors(value), all=Reflect.ownKeys(value);
  return all.length===keys.length&&keys.every(k=>Object.hasOwn(desc,k)&&"value" in desc[k]!);
}
function binding(value:unknown):Binding|null{
  if(!plain(value,FIELDS)||!FIELDS.every(k=>typeof value[k]==="string"&&ID.test(value[k] as string)))return null;
  return Object.freeze(Object.fromEntries(FIELDS.map(k=>[k,value[k]]))) as Binding;
}
function equal(a:Binding,b:Binding){return FIELDS.every(k=>a[k]===b[k]);}
function trustedBool(fn:()=>boolean):boolean{try{return fn()===true;}catch{return false;}}
function bytes(value:unknown):Uint8Array|null{
  if(types.isProxy(value)||!types.isUint8Array(value)||types.isSharedArrayBuffer(bufferOf.call(value)))return null;
  const n:number=byteLength.call(value);
  if(n>LIMITS.bytes)return null;
  const copy=new Uint8Array(n); copy.set(value); return copy;
}
function eventKind(value:unknown):"visible_delta"|"terminal"|null{
  if(typeof value!=="object"||value===null||types.isProxy(value))return null;
  const d=Object.getOwnPropertyDescriptor(value,"kind");
  return d&&"value" in d&&(d.value==="visible_delta"||d.value==="terminal")?d.value:null;
}
const finishReasons=["stop","length","cancelled","error","unknown"] as const;
export class MachineLeafController{
  readonly #binding:Binding|null; readonly #guard:Guard|null; readonly #adapter:TrustedAdapter|null;
  #state:Status; #reason:string|null=null; #next=0; #active=false;
  #stop:StopIntent|null=null; #stopConsidered=false; #drain=false; #terminalObserved=false; #ambiguity=0;
  constructor(config:Config,adapter?:TrustedAdapter){
    if(plain(config,["optIn"])&&config.optIn===false){
      this.#binding=null;this.#guard=null;this.#adapter=null;this.#state="BYPASS";
    }else{
      if(!plain(config,["optIn","lane","binding"])||config.optIn!==true||config.lane!=="raw-machine-json")
        throw new Error("invalid machine lane");
      const b=binding(config.binding);
      if(!b||!adapter||typeof adapter.verifyEvent!=="function"||typeof adapter.mayRequestStop!=="function"||
        typeof adapter.verifyPhysicalDrain!=="function")throw new Error("missing trusted adapter");
      this.#binding=b;this.#guard=new Guard();this.#adapter=Object.freeze({
        verifyEvent:adapter.verifyEvent.bind(adapter),mayRequestStop:adapter.mayRequestStop.bind(adapter),
        verifyPhysicalDrain:adapter.verifyPhysicalDrain.bind(adapter)});
      this.#state="RECEIVING";
    }
    Object.freeze(this);
  }
  #result():Result{
    return Object.freeze({state:this.#state,reason:this.#reason,stopEligible:this.#stop!==null&&!this.#stopConsidered&&!this.#terminalObserved&&!this.#drain,
      drainObserved:this.#drain,parentSubmission:this.#state==="BYPASS"?"EXISTING_POLICY":"BLOCK",advisory_only:true});
  }
  /** Advisory local admission: this existing attempt is single-shot. Never authorizes submissions. */
  parentSubmissionGate():Result["parentSubmission"]{return this.#result().parentSubmission;}
  #reject(reason:string):Result{
    if(this.#state!=="REJECTED"){this.#state="REJECTED";this.#reason=reason;}
    return this.#result();
  }
  #uncertain(reason:string):Result{this.#stop=null;this.#ambiguity++;return this.#reject(reason);}
  #event(value:unknown):{kind:"visible_delta";seq:number;chunk:Uint8Array;digest:string}|
    {kind:"terminal";seq:number;finish:string;digest:string}|null{
    const kind=eventKind(value);
    if(kind===null||!plain(value,kind==="visible_delta"?["kind","binding","seq","chunk"]:["kind","binding","seq","finish"]))return null;
    const b=binding(value.binding);
    if(!b||!equal(b,this.#binding!)||typeof value.seq!=="number"||!Number.isSafeInteger(value.seq)||
      value.seq!==this.#next||value.seq<0||value.seq>=MAX_EVENTS)return null;
    if(kind==="visible_delta"){
      const chunk=bytes(value.chunk);
      return chunk===null?null:{kind,seq:value.seq,chunk,digest:sha(chunk)};
    }
    if(typeof value.finish!=="string"||!finishReasons.some(f=>f===value.finish))return null;
    return {kind,seq:value.seq,finish:value.finish,digest:sha(value.finish)};
  }
  observe(value:unknown):Result{
    if(this.#state==="BYPASS")return this.#result(); // no event/adapter inspection, no guard.
    if(this.#active)return this.#uncertain("reentrant");
    if(this.#drain)return this.#result(); // stale post-release output cannot promote.
    this.#active=true;
    try{
      const event=this.#event(value);
      if(event===null)return this.#uncertain("event_mismatch");
      const evidence:Evidence=Object.freeze({binding:this.#binding!,seq:event.seq,kind:event.kind,digest:event.digest});
      if(!trustedBool(()=>this.#adapter!.verifyEvent(evidence)))return this.#uncertain("event_unverified");
      this.#next++;
      // Preserve sticky rejection even if a verified late completion arrives.
      if(this.#state==="REJECTED"){
        if(event.kind==="terminal")this.#terminalObserved=true;
        return this.#result();
      }
      if(this.#state==="SYNTAX_ONLY")return this.#reject("after_terminal");
      if(event.kind==="terminal"){
        this.#terminalObserved=true;
        if(event.finish!=="stop")return this.#reject("nonstop_finish");
        const out=this.#guard!.finish();
        if(out.status!=="VALID_SYNTAX")return this.#reject(out.reason??"invalid_finish");
        this.#state="SYNTAX_ONLY";return this.#result();
      }
      const out=this.#guard!.feed(event.chunk);
      if(out.status==="REJECT"){
        this.#stop=Object.freeze({kind:"STOP_INTENT",binding:this.#binding!,seq:event.seq,reason:out.reason!,advisory_only:true});
        return this.#reject(out.reason!);
      }
      return this.#result();
    }catch{return this.#uncertain("event_invalid");}
    finally{this.#active=false;}
  }
  /** Returns at most one advisory intent, never calls transport. Denial/throw is not retried. */
  takeStopIntent():StopIntent|null{
    if(this.#active||this.#stop===null||this.#stopConsidered||this.#terminalObserved||this.#drain)return null;
    const intent=this.#stop;this.#stopConsidered=true;this.#active=true;
    try{return trustedBool(()=>this.#adapter!.mayRequestStop(intent))&&this.#stop===intent?intent:null;}
    finally{this.#active=false;}
  }
  /** Requires a distinct trusted backend observation. ACK/terminal/idle alone cannot release. */
  observeDrain(value:unknown):boolean{
    if(this.#state==="BYPASS"||this.#state==="RECEIVING"||this.#active||this.#drain||
      !plain(value,["binding","evidence_sha","physical_released"])||value.physical_released!==true||
      typeof value.evidence_sha!=="string"||!HASH.test(value.evidence_sha))return false;
    const b=binding(value.binding);
    if(!b||!equal(b,this.#binding!))return false;
    const receipt:DrainReceipt=Object.freeze({binding:b,evidence_sha:value.evidence_sha,physical_released:true});
    const generation=this.#ambiguity;this.#active=true;
    try{
      if(!trustedBool(()=>this.#adapter!.verifyPhysicalDrain(receipt))||generation!==this.#ambiguity)return false;
      this.#drain=true;return true;
    }finally{this.#active=false;}
  }
  snapshot():Result{return this.#result();}
}
