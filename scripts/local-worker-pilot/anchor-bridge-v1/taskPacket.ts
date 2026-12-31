/** Pure parent-authorized excerpt assembly, no source reads, tokenizer, model or network. */
import {createHash} from "node:crypto";
import {types,TextDecoder} from "node:util";
type Digest=string;
const MAX_FILE=2*1024*1024,MAX_BASE_TOTAL=4*1024*1024,MAX_EXCERPTS=32768,MAX_PACKET=65536;
const MAX_FILES=4,MAX_RANGES=16,MAX_ANCHORS=8,MAX_OLD=12288;
export interface Range {
  readonly ref:string;readonly start_byte:number;readonly end_byte:number;readonly sha256:Digest;
}
export interface Anchor {
  readonly ref:string;readonly kind:"line"|"substring";readonly start_byte:number;readonly end_byte:number;readonly old_sha:Digest;
}
export interface FileAuthority {
  readonly ref:string;readonly path:string;readonly base_sha:Digest;readonly file_evidence:Digest;
  readonly disclosure_evidence:Digest;readonly ranges:readonly Range[];readonly anchors:readonly Anchor[];
}
export interface Scope {
  readonly version:1;readonly tenant:string;readonly project:string;readonly owner:string;
  readonly task_id:string;readonly generation:Digest;readonly clone_id:string;readonly session_id:string;
  readonly consent_sha:Digest;readonly issued_at:number;readonly expires_at:number;
  readonly files:readonly FileAuthority[];
}
export interface Snapshot {
  readonly ref:string;readonly base_sha:Digest;readonly file_evidence:Digest;readonly bytes_b64:string;
}
export interface Observation {
  readonly scope_sha:Digest;readonly consent_sha:Digest;readonly file_set_sha:Digest;
  readonly live_evidence:Digest;readonly observed_at:number;readonly revoked:false;
}
export interface SymbolRequirement {readonly file_ref:string;readonly range_ref:string;readonly literal:string;readonly sha256:Digest}
export interface ParentContract {
  readonly text:string;readonly disclosure_evidence:Digest;readonly symbols:readonly SymbolRequirement[];
}
export interface Budget {readonly max_packet_bytes:number;readonly max_packet_tokens:number;readonly tokenizer_sha:Digest}
interface PrivateAnchor extends Anchor {readonly range_ref:string}
interface PrivateFile {
  readonly ref:string;readonly path:string;readonly base_sha:Digest;readonly file_evidence:Digest;
  readonly ranges:readonly Range[];readonly anchors:readonly PrivateAnchor[];readonly allowed_old_sha:readonly Digest[];
}
export interface PacketPlan {
  readonly status:"READY_FOR_TOKENIZE";readonly alias_translation_required:true;readonly packet_b64:string;readonly packet_sha:Digest;readonly packet_bytes:number;
  readonly source_excerpt_bytes:number;readonly scope_sha:Digest;readonly consent_sha:Digest;readonly file_set_sha:Digest;
  readonly budget:Budget;readonly private_handoff:readonly PrivateFile[];
  readonly provenance_sha:Digest;readonly plan_sha:Digest;
}
/** Additive private, issued anchor mode. Existing compact PacketPlan unchanged. */
export interface AnchorPacketPlan extends PacketPlan {readonly anchor_map_sha:Digest;}
type AnchorMapFile={readonly path:string;readonly base_sha:Digest;readonly newline_for_no_eol:null;
  readonly anchors:readonly {readonly id:string;readonly start_byte:number;readonly end_byte:number;readonly old_sha:Digest}[]};
export interface TokenObservation {
  readonly packet_sha:Digest;readonly tokenizer_sha:Digest;readonly actual_tokens:number;readonly count_evidence:Digest;
}
export class PacketError extends Error{readonly code:string;constructor(code:string){super(code);this.name="PacketError";this.code=code;}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new PacketError(code);}
function obj(x:unknown,keys:readonly string[]):asserts x is Record<string,unknown>{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x));
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const d=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable));
}
function arr(x:unknown,max:number,min=0):asserts x is readonly unknown[]{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&Array.isArray(x)&&x.length>=min&&x.length<=max);
  req(Object.getPrototypeOf(x)===Array.prototype&&Reflect.ownKeys(x).length===x.length+1);
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));req(d&&Object.hasOwn(d,"value"));}
}
function id(x:unknown):asserts x is string{req(typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x),"identity");}
function digest(x:unknown):asserts x is Digest{req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity");}
function int(x:unknown,lo:number,hi:number):asserts x is number{req(typeof x==="number"&&Number.isSafeInteger(x)&&x>=lo&&x<=hi,"limit");}
function safePath(x:unknown):asserts x is string{
  req(typeof x==="string"&&x.length>0&&x.length<=240,"scope");
  const parts=x.split("/");req(parts.length<=12,"scope");
  for(const p of parts){req(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(p)&&!/[\r\n]/.test(p)&&!p.endsWith("."),"scope");
    req(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(p.split(".")[0]),"scope");}
}
function text(x:unknown,max:number,nonempty:boolean):asserts x is string{
  req(typeof x==="string"&&x.isWellFormed()&&Buffer.byteLength(x)<=max&&(!nonempty||x.length>0),"text");
  req(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x)&&!/\r(?!\n)/.test(x),"text");
}
function canonical(x:unknown):string{
  if(x===null||["string","number","boolean"].includes(typeof x))return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
function sha(x:Uint8Array|string):Digest{return createHash("sha256").update(x).digest("hex");}
function hash(x:unknown):Digest{return sha(canonical(x));}
function copy<T>(x:T):T{return JSON.parse(canonical(x)) as T;}
function freeze<T>(x:T):T{if(x!==null&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
function b64(x:unknown,max:number):Buffer{
  req(typeof x==="string"&&x.length<=Math.ceil(max/3)*4&&x.length%4===0,"size");
  const b=Buffer.from(x,"base64");req(b.length<=max&&b.toString("base64")===x,"encoding");return b;
}
function decode(b:Buffer):string{
  let s:string;try{s=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b);}catch{throw new PacketError("utf8-boundary");}
  text(s,b.length,false);req(Buffer.from(s,"utf8").equals(b),"encoding");return s;
}
function span(x:Record<string,unknown>,max:number):void{
  int(x.start_byte,0,MAX_FILE);int(x.end_byte,1,MAX_FILE);req(x.end_byte>x.start_byte&&x.end_byte-x.start_byte<=max,"range");
}
function scope(s:unknown):asserts s is Scope{
  obj(s,["version","tenant","project","owner","task_id","generation","clone_id","session_id","consent_sha","issued_at","expires_at","files"]);
  req(s.version===1,"protocol");for(const k of ["tenant","project","owner","task_id","clone_id","session_id"])id(s[k]);
  digest(s.generation);digest(s.consent_sha);int(s.issued_at,1,1e12);int(s.expires_at,s.issued_at+1,1e12);
  req(s.expires_at-s.issued_at<=3600,"stale");
  arr(s.files,MAX_FILES,1);const paths=new Set<string>();let nr=0,na=0;
  for(let i=0;i<s.files.length;i++){
    const f=s.files[i];obj(f,["ref","path","base_sha","file_evidence","disclosure_evidence","ranges","anchors"]);
    req(f.ref==="f"+(i+1),"alias");safePath(f.path);req(!paths.has(f.path.toLowerCase()),"scope");paths.add(f.path.toLowerCase());
    for(const k of ["base_sha","file_evidence","disclosure_evidence"])digest(f[k]);
    arr(f.ranges,MAX_RANGES,1);arr(f.anchors,MAX_ANCHORS);nr+=f.ranges.length;na+=f.anchors.length;
    req(nr<=MAX_RANGES&&na<=MAX_ANCHORS,"limit");
    let prior=0;
    for(let j=0;j<f.ranges.length;j++){
      const r=f.ranges[j];obj(r,["ref","start_byte","end_byte","sha256"]);req(r.ref==="r"+(j+1),"alias");
      span(r,MAX_EXCERPTS);digest(r.sha256);req((r.start_byte as number)>=prior,"range-overlap-order");prior=r.end_byte as number;
    }
    prior=0;
    for(let j=0;j<f.anchors.length;j++){
      const a=f.anchors[j];obj(a,["ref","kind","start_byte","end_byte","old_sha"]);req(a.ref==="a"+(j+1),"alias");
      req(a.kind==="line"||a.kind==="substring","anchor");span(a,MAX_OLD);digest(a.old_sha);
      req((a.start_byte as number)>=prior,"anchor-overlap-order");prior=a.end_byte as number;
    }
  }
  req(na>=1,"anchor");
}
export function scopeHash(s:Scope):Digest{scope(s);return hash(s);}
export function fileSetHash(s:Scope):Digest{scope(s);return hash(s.files.map(f=>({ref:f.ref,path:f.path,base_sha:f.base_sha,file_evidence:f.file_evidence})));}
function live(s:Scope,o:Observation,now:number):void{
  int(now,1,1e12);scope(s);obj(o,["scope_sha","consent_sha","file_set_sha","live_evidence","observed_at","revoked"]);
  for(const k of ["scope_sha","consent_sha","file_set_sha","live_evidence"] as const)digest(o[k]);
  int(o.observed_at,1,1e12);
  req(o.scope_sha===scopeHash(s)&&o.consent_sha===s.consent_sha&&o.file_set_sha===fileSetHash(s)&&o.revoked===false,"scope");
  req(s.issued_at<=o.observed_at&&o.observed_at<=now&&now<s.expires_at&&now-o.observed_at<=5,"stale");
}
function parent(p:unknown):asserts p is ParentContract{
  obj(p,["text","disclosure_evidence","symbols"]);text(p.text,8192,true);digest(p.disclosure_evidence);arr(p.symbols,16);
  const used=new Set();
  for(const sym of p.symbols){obj(sym,["file_ref","range_ref","literal","sha256"]);id(sym.file_ref);id(sym.range_ref);
    text(sym.literal,256,true);req(!sym.literal.includes("\n"),"symbol");digest(sym.sha256);req(sha(sym.literal)===sym.sha256,"symbol");
    const key=sym.file_ref+"\0"+sym.range_ref+"\0"+sym.sha256;req(!used.has(key),"symbol");used.add(key);}
}
function budget(b:unknown):asserts b is Budget{
  obj(b,["max_packet_bytes","max_packet_tokens","tokenizer_sha"]);
  int(b.max_packet_bytes,1,MAX_PACKET);int(b.max_packet_tokens,1,32768);digest(b.tokenizer_sha);
}
function splitCrlf(b:Buffer,i:number):boolean{return i>0&&i<b.length&&b[i-1]===13&&b[i]===10;}
function lineStart(b:Buffer,i:number):boolean{return i===0||b[i-1]===10;}
function lineEnd(b:Buffer,i:number):boolean{return i===b.length||b[i]===10&&!splitCrlf(b,i)||b[i]===13&&b[i+1]===10;}
function exactUnique(b:Buffer,old:Buffer,kind:Anchor["kind"],requested:number):void{
  // Exact byte equality only within already supplied authorized snapshot;
  // no parser or filesystem scan. The downstream compiler also revalidates.
  let at=b.indexOf(old),found=-1;
  while(at>=0){
    if(kind==="substring"||lineStart(b,at)&&lineEnd(b,at+old.length)){
      req(found<0,"ambiguous-anchor");found=at;
    }
    at=b.indexOf(old,at+1);
  }
  req(found===requested,"anchor");
}
const issued=new WeakSet<PacketPlan>(),anchorIssued=new WeakSet<PacketPlan>();
function anchorMap(files:readonly PrivateFile[]):readonly AnchorMapFile[]{
  return files.filter(f=>f.anchors.length>0).map(f=>({path:f.path,base_sha:f.base_sha,newline_for_no_eol:null,
    anchors:f.anchors.map(a=>({id:f.ref+"."+a.ref,start_byte:a.start_byte,end_byte:a.end_byte,old_sha:a.old_sha}))}));
}
export function isIssuedAnchorPacket(plan:PacketPlan):plan is AnchorPacketPlan{return anchorIssued.has(plan);}
export function anchorMapForIssuedPlan(plan:AnchorPacketPlan):readonly AnchorMapFile[]{
  req(anchorIssued.has(plan),"anchor-packet");return freeze(anchorMap(plan.private_handoff));
}
function assemblePacketInternal(s:Scope,snapshots:readonly Snapshot[],p:ParentContract,b:Budget,o:Observation,now:number,anchorMode:boolean):PacketPlan|AnchorPacketPlan{
  live(s,o,now);parent(p);budget(b);
  // Parent instructions use neutral aliases, not the private path metadata.
  // Exact source content itself is separately approved; no redaction/scanning
  // of its semantics, which would break the old-byte contract.
  for(const f of s.files)req(!p.text.includes(f.path)&&p.symbols.every(x=>!x.literal.includes(f.path)),"path-disclosure");
  arr(snapshots,MAX_FILES,1);req(snapshots.length===s.files.length,"scope");
  const byRef=new Map<string,Snapshot>();
  for(const x of snapshots){obj(x,["ref","base_sha","file_evidence","bytes_b64"]);id(x.ref);digest(x.base_sha);digest(x.file_evidence);
    req(typeof x.bytes_b64==="string"&&!byRef.has(x.ref),"scope");byRef.set(x.ref,x as unknown as Snapshot);}
  let baseTotal=0,sourceTotal=0;
  const privateFiles:PrivateFile[]=[],publicFiles:Array<Record<string,unknown>>=[];
  const excerpts=new Map<string,Buffer>();
  for(const f of s.files){
    const snap=byRef.get(f.ref);req(snap&&snap.base_sha===f.base_sha&&snap.file_evidence===f.file_evidence,"stale-base");
    const bytes=b64(snap.bytes_b64,MAX_FILE);req(sha(bytes)===f.base_sha,"stale-base");
    baseTotal+=bytes.length;req(baseTotal<=MAX_BASE_TOTAL,"size");
    const full=decode(bytes);req(!(full.includes("\r\n")&&/(^|[^\r])\n/.test(full)),"mixed-newlines");
    const ranges:Array<Record<string,unknown>>=[],anchors:Array<Record<string,unknown>>=[],privateAnchors:PrivateAnchor[]=[];
    for(const r of f.ranges){
      req(r.end_byte<=bytes.length&&lineStart(bytes,r.start_byte)&&(r.end_byte===bytes.length||bytes[r.end_byte-1]===10),"line-boundary");
      req(!splitCrlf(bytes,r.start_byte)&&!splitCrlf(bytes,r.end_byte),"newline-boundary");
      const segment=bytes.subarray(r.start_byte,r.end_byte);req(sha(segment)===r.sha256,"range-sha");
      sourceTotal+=segment.length;req(sourceTotal<=MAX_EXCERPTS,"excerpt-budget");
      const decoded=decode(segment);
      excerpts.set(f.ref+"\0"+r.ref,segment);ranges.push({ref:r.ref,text:decoded,excerpt_sha:r.sha256});
    }
    for(const a of f.anchors){
      if(anchorMode)req(a.kind==="substring","anchor-mode-substring-only");
      req(a.end_byte<=bytes.length&&!splitCrlf(bytes,a.start_byte)&&!splitCrlf(bytes,a.end_byte),"anchor-boundary");
      const r=f.ranges.find(r=>r.start_byte<=a.start_byte&&a.end_byte<=r.end_byte);req(r,"anchor-outside-excerpt");
      const old=bytes.subarray(a.start_byte,a.end_byte),decoded=decode(old);
      req(sha(old)===a.old_sha,"anchor-sha");
      if(a.kind==="line")req(!decoded.includes("\n")&&decoded.trim().length>0&&lineStart(bytes,a.start_byte)&&lineEnd(bytes,a.end_byte),"anchor-line");
      exactUnique(bytes,old,a.kind,a.start_byte);
      const relStart=a.start_byte-r.start_byte,relEnd=a.end_byte-r.start_byte;
      anchors.push({ref:a.ref,range_ref:r.ref,kind:a.kind,start_byte:relStart,end_byte:relEnd,old_sha:a.old_sha,
        ...(anchorMode?{anchor_id:f.ref+"."+a.ref}:{})});
      privateAnchors.push({...a,range_ref:r.ref});
    }
    privateFiles.push({ref:f.ref,path:f.path,base_sha:f.base_sha,file_evidence:f.file_evidence,
      ranges:copy(f.ranges),anchors:privateAnchors,allowed_old_sha:privateAnchors.map(a=>a.old_sha)});
    publicFiles.push({ref:f.ref,excerpts:ranges,anchors});
  }
  const symbols=[];
  for(const sym of p.symbols){
    const segment=excerpts.get(sym.file_ref+"\0"+sym.range_ref);
    req(segment&&segment.indexOf(Buffer.from(sym.literal,"utf8"))>=0,"missing-symbol");
    symbols.push({file_ref:sym.file_ref,range_ref:sym.range_ref,literal:sym.literal});
  }
  // Model-facing packet never inserts private path/host/owner/base or scope
  // metadata; contract and source content are explicitly caller-disclosed data.
  const packet=Buffer.from(canonical({protocol:"parent-task-packet-v1",
      patch_protocol:anchorMode?"anchor-patch-v1":"compact-patch-v2",
      patch_path_namespace:anchorMode?"neutral-anchor-id-only":"neutral-file-ref-only",
      ...(anchorMode?{anchor_selection:"all-declared-ids-exactly-once"}:{}),
      contract:p.text,required_symbols:symbols,files:publicFiles}),"utf8");
  req(packet.length<=b.max_packet_bytes,"packet-budget");
  const partial={status:"READY_FOR_TOKENIZE" as const,alias_translation_required:true as const,packet_b64:packet.toString("base64"),packet_sha:sha(packet),packet_bytes:packet.length,
    source_excerpt_bytes:sourceTotal,scope_sha:scopeHash(s),consent_sha:s.consent_sha,file_set_sha:fileSetHash(s),
    budget:copy(b),private_handoff:privateFiles,provenance_sha:hash({scope:s,contract:p,budget:b,observation:o,packet_sha:sha(packet)})};
  if(anchorMode){
    // Match the reviewed anchor adapter's fixed-key canonical private map serialization.
    const anchor_map_sha=sha(JSON.stringify({protocol:"anchor-patch-v1",task_id:s.task_id,generation:s.generation,allowed:anchorMap(privateFiles)}));
    const anchorPartial={...partial,anchor_map_sha};
    const plan=freeze({...anchorPartial,plan_sha:hash(anchorPartial)});issued.add(plan);anchorIssued.add(plan);return plan;
  }
  const plan=freeze({...partial,plan_sha:hash(partial)});issued.add(plan);return plan;
}
export function assemblePacket(s:Scope,snapshots:readonly Snapshot[],p:ParentContract,b:Budget,o:Observation,now:number):PacketPlan{
  return assemblePacketInternal(s,snapshots,p,b,o,now,false);
}
export function assembleAnchorPacket(s:Scope,snapshots:readonly Snapshot[],p:ParentContract,b:Budget,o:Observation,now:number):AnchorPacketPlan{
  const plan=assemblePacketInternal(s,snapshots,p,b,o,now,true);req(isIssuedAnchorPacket(plan),"anchor-packet");return plan;
}
export function verifyPacketBudget(plan:PacketPlan,s:Scope,o:Observation,now:number,t:TokenObservation):
  {readonly status:"PACKET_COUNT_OK_NOT_DISPATCH_AUTHORITY";readonly plan_sha:Digest;readonly packet_sha:Digest;readonly actual_tokens:number}{
  req(typeof plan==="object"&&plan!==null&&!types.isProxy(plan)&&issued.has(plan),"plan");
  live(s,o,now);req(plan.scope_sha===scopeHash(s)&&plan.consent_sha===s.consent_sha&&plan.file_set_sha===fileSetHash(s),"stale");
  obj(t,["packet_sha","tokenizer_sha","actual_tokens","count_evidence"]);
  digest(t.packet_sha);digest(t.tokenizer_sha);digest(t.count_evidence);int(t.actual_tokens,1,1e7);
  req(t.packet_sha===plan.packet_sha&&t.tokenizer_sha===plan.budget.tokenizer_sha,"token-identity");
  req(t.actual_tokens<=plan.budget.max_packet_tokens,"token-budget");
  return Object.freeze({status:"PACKET_COUNT_OK_NOT_DISPATCH_AUTHORITY",plan_sha:plan.plan_sha,packet_sha:plan.packet_sha,actual_tokens:t.actual_tokens});
}
