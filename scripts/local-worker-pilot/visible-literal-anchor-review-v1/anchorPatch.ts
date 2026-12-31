/** Optional pure anchor-ID front end. No auth, model, I/O, commands, or apply authority. */
import {createHash} from "node:crypto";
import {types,TextDecoder} from "node:util";
import {compilePatch} from "../packet-bridge-v1/compactPatch.ts";
import type {BaseSnapshot,Contract,PatchPlan} from "../packet-bridge-v1/compactPatch.ts";
const P="anchor-patch-v1" as const;
const MAX_RESPONSE=65536,MAX_FILE=2*1024*1024,MAX_TOTAL_FILE=4*1024*1024,
  MAX_OLD=12288,MAX_NEW=32768,MAX_TOTAL_NEW=49152,MAX_FILES=4,MAX_ANCHORS=8;
type Digest=string;
type Anchor={readonly id:string;readonly start_byte:number;readonly end_byte:number;readonly old_sha:Digest};
type Authority={readonly path:string;readonly base_sha:Digest;readonly newline_for_no_eol:"lf"|"crlf"|null;readonly anchors:readonly Anchor[]};
export interface AnchorContract {
  readonly protocol:typeof P;readonly task_id:string;readonly generation:Digest;
  /** Exact raw response digest from authenticated transport, NEVER worker-supplied metadata. */
  readonly response_sha:Digest;readonly anchor_map_sha:Digest;readonly allowed:readonly Authority[];
}
export interface AnchorPlan {
  readonly status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY";
  readonly protocol:typeof P;readonly raw_response_sha:Digest;
  readonly expanded_response_sha:Digest;readonly anchor_map_sha:Digest;
  readonly anchor_bindings:readonly Readonly<{anchor:string;path:string;start_byte:number;end_byte:number;old_sha:Digest;replacement_sha:Digest}>[];
  readonly compact_plan:PatchPlan;
}
export class AnchorError extends Error {readonly code:string;constructor(code:string){super(code);this.name="AnchorError";this.code=code}}
function req(ok:unknown,code="schema"):asserts ok {if(!ok)throw new AnchorError(code)}
const sha=(b:Buffer|string)=>createHash("sha256").update(b).digest("hex");
const digest=(x:unknown):x is Digest=>typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x);
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x);
const integer=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
function obj(x:unknown,keys:readonly string[]):asserts x is Record<string,unknown>{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&!Array.isArray(x));
  req(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  const d=Object.getOwnPropertyDescriptors(x);
  req(Reflect.ownKeys(d).length===keys.length&&keys.every(k=>Object.hasOwn(d,k)&&Object.hasOwn(d[k],"value")&&d[k].enumerable));
}
function arr(x:unknown,max:number,min=1):asserts x is readonly unknown[]{
  req(typeof x==="object"&&x!==null&&!types.isProxy(x)&&Array.isArray(x)&&x.length>=min&&x.length<=max);
  req(Object.getPrototypeOf(x)===Array.prototype&&Reflect.ownKeys(x).length===x.length+1);
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));req(d&&Object.hasOwn(d,"value"))}
}
function b64(s:unknown,max:number):Buffer{
  req(typeof s==="string"&&s.length<=Math.ceil(max/3)*4&&s.length%4===0,"size");
  const b=Buffer.from(s,"base64");req(b.length<=max&&b.toString("base64")===s,"encoding");return b;
}
function strict(s:unknown,max:number,nonempty=false):asserts s is string {
  req(typeof s==="string"&&s.isWellFormed()&&Buffer.byteLength(s)<=max&&(!nonempty||s.length>0),"text-size");
  req(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)&&!/\r(?!\n)/.test(s),"text-newline");
}
function decode(b:Buffer,max:number):string{
  let s:string;try{s=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b)}catch{throw new AnchorError("encoding")}
  strict(s,max);req(Buffer.from(s,"utf8").equals(b),"encoding");return s;
}
function newline(s:string):"lf"|"crlf"|null{
  const crlf=s.includes("\r\n"),lf=/(^|[^\r])\n/.test(s);
  req(!(crlf&&lf),"mixed-newlines");return crlf?"crlf":lf?"lf":null;
}
/** Deliberately narrow grammar; no general JSON.parse of whole document before duplicate check. */
function parse(raw:string,literalOnly=false):readonly {anchor:string;replacement:string}[]{
  let i=0;
  const ws=()=>{while(i<raw.length&&/[ \t\r\n]/.test(raw[i]))i++};
  const take=(ch:string)=>{ws();req(raw[i]===ch,"json");i++};
  function str():string{
    ws();req(raw[i]==='"',"json");const start=i++;
    while(i<raw.length){
      const ch=raw[i++];
      if(ch==='"'){
        let v:unknown;try{v=JSON.parse(raw.slice(start,i))}catch{throw new AnchorError("json")}
        req(typeof v==="string"&&v.isWellFormed(),"json");return v;
      }
      if(ch==="\\"){req(i<raw.length,"json");i++}else req(ch.charCodeAt(0)>=32,"json");
    }
    throw new AnchorError("json");
  }
  function fields(keys:readonly string[],read:(key:string)=>void){
    take("{");const seen=new Set<string>();
    for(let n=0;n<keys.length;n++){
      if(n)take(",");
      const k=str();req(keys.includes(k)&&!seen.has(k),"duplicate-or-unknown-key");seen.add(k);take(":");read(k);
    }
    take("}");
  }
  let protocol:string|undefined,edits:{anchor:string;replacement:string}[]|undefined;
  fields(["protocol","edits"],k=>{
    if(k==="protocol"){protocol=str();return}
    take("[");edits=[];ws();
    while(raw[i]!=="]"){
      req(edits.length<MAX_ANCHORS,"count");if(edits.length)take(",");
      let anchor:string|undefined,replacement:string|undefined;
      fields(["anchor","replacement"],key=>{if(key==="anchor")anchor=str();else replacement=str()});
      req(anchor!==undefined&&replacement!==undefined,"schema");
      if(literalOnly)strict(anchor,MAX_OLD,true);else req(id(anchor),"schema");
      strict(replacement,MAX_NEW);
      edits.push({anchor,replacement});ws();
    }
    take("]");
  });
  ws();req(i===raw.length&&protocol===P&&edits&&edits.length>0,"protocol");
  return edits;
}
function safePath(x:unknown):x is string{
  return typeof x==="string"&&x.length<=240&&x.length>0&&!/[\r\n]/.test(x)&&x.split("/").length<=12&&
    x.split("/").every(p=>/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(p)&&!p.endsWith(".")&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(p.split(".")[0]));
}
/**
 * Parent must issue and authenticate immutable allowed anchor map/base and response digest
 * through existing bridge/lease outside this module. Every ID must appear once.
 */
function validateContract(c:AnchorContract,bases:readonly BaseSnapshot[]):void{
  obj(c,["protocol","task_id","generation","response_sha","anchor_map_sha","allowed"]);
  req(c.protocol===P&&id(c.task_id)&&digest(c.generation)&&digest(c.response_sha)&&digest(c.anchor_map_sha),"identity");
  arr(c.allowed,MAX_FILES);arr(bases,MAX_FILES);req(bases.length===c.allowed.length,"scope");
}
/** Shared exact source/map validation; no recovery/scope expansion. */
function boundMap(c:AnchorContract,bases:readonly BaseSnapshot[]){
  const snapshots=new Map<string,{base:BaseSnapshot;bytes:Buffer;text:string;style:"lf"|"crlf"|null}>();
  let totalBase=0;
  for(const b of bases){
    obj(b,["path","sha256","bytes_b64"]);req(safePath(b.path)&&digest(b.sha256)&&!snapshots.has(b.path.toLowerCase()),"scope");
    const bytes=b64(b.bytes_b64,MAX_FILE);totalBase+=bytes.length;req(totalBase<=MAX_TOTAL_FILE&&sha(bytes)===b.sha256,"stale-base");
    const text=decode(bytes,MAX_FILE);
    snapshots.set(b.path.toLowerCase(),{base:b,bytes,text,style:newline(text)});
  }
  const map=new Map<string,{anchor:Anchor;path:string;old:string;style:"lf"|"crlf"|null}>();
  const allowed:Contract["allowed"][number][]=[];
  const files=new Set<string>();
  const canonicalFiles:Authority[]=[];
  for(const f of c.allowed){
    obj(f,["path","base_sha","newline_for_no_eol","anchors"]);req(safePath(f.path)&&digest(f.base_sha)&&
      (f.newline_for_no_eol===null||f.newline_for_no_eol==="lf"||f.newline_for_no_eol==="crlf"),"scope");
    const key=f.path.toLowerCase(),snap=snapshots.get(key);
    req(!files.has(key)&&snap&&snap.base.path===f.path&&snap.base.sha256===f.base_sha,"stale-base");files.add(key);
    arr(f.anchors,MAX_ANCHORS);
    const ranges:{start:number;end:number}[]=[],hashes:Digest[]=[],canonicalAnchors:Anchor[]=[];
    for(const a of f.anchors){
      obj(a,["id","start_byte","end_byte","old_sha"]);
      req(id(a.id)&&!map.has(a.id)&&map.size<MAX_ANCHORS&&integer(a.start_byte)&&integer(a.end_byte)&&
        a.end_byte>a.start_byte&&a.end_byte<=snap.bytes.length&&a.end_byte-a.start_byte<=MAX_OLD&&digest(a.old_sha),"anchor");
      req(ranges.every(r=>a.end_byte<=r.start||a.start_byte>=r.end),"overlap");
      const oldBytes=snap.bytes.subarray(a.start_byte,a.end_byte);
      req(sha(oldBytes)===a.old_sha,"anchor-sha");
      const old=decode(oldBytes,MAX_OLD);strict(old,MAX_OLD,true);
      req(snap.bytes.indexOf(oldBytes)===a.start_byte&&snap.bytes.indexOf(oldBytes,a.start_byte+1)<0,"ambiguous-anchor");
      const splits=(at:number)=>at>0&&at<snap.bytes.length&&snap.bytes[at-1]===13&&snap.bytes[at]===10;
      req(!splits(a.start_byte)&&!splits(a.end_byte),"newline-boundary");
      ranges.push({start:a.start_byte,end:a.end_byte});hashes.push(a.old_sha);
      canonicalAnchors.push({id:a.id,start_byte:a.start_byte,end_byte:a.end_byte,old_sha:a.old_sha});
      map.set(a.id,{anchor:a,path:f.path,old,style:snap.style??f.newline_for_no_eol});
    }
    allowed.push({path:f.path,base_sha:f.base_sha,indent_recovery:false,newline_for_no_eol:f.newline_for_no_eol,allowed_old_sha:hashes});
    canonicalFiles.push({path:f.path,base_sha:f.base_sha,newline_for_no_eol:f.newline_for_no_eol,anchors:canonicalAnchors});
  }
  // Exact private map digest pinned by parent before dispatch; not worker metadata.
  const mapSha=sha(JSON.stringify({protocol:P,task_id:c.task_id,generation:c.generation,allowed:canonicalFiles}));
  req(mapSha===c.anchor_map_sha,"anchor-map-binding");
  return {map,allowed,mapSha,snapshots};
}
export function compileAnchorPatch(c:AnchorContract,bases:readonly BaseSnapshot[],response_b64:string):AnchorPlan{
  validateContract(c,bases);
  const raw=b64(response_b64,MAX_RESPONSE);req(raw.length>0&&sha(raw)===c.response_sha,"response-identity");
  const proposed=parse(decode(raw,MAX_RESPONSE));
  const {map,allowed,mapSha}=boundMap(c,bases);
  req(map.size===proposed.length,"missing-or-extra-anchor");
  const seen=new Set<string>();let totalNew=0;
  const edits:{path:string;kind:"substring";old:string;replacement:string}[]=[];
  const bindings:AnchorPlan["anchor_bindings"][number][]=[];
  for(const e of proposed){
    const m=map.get(e.anchor);req(m&&!seen.has(e.anchor),"unknown-or-duplicate-anchor");seen.add(e.anchor);
    const style=newline(e.replacement);req(style===null||style===m.style,"newline-style");
    req(e.replacement!==m.old,"noop");totalNew+=Buffer.byteLength(e.replacement);req(totalNew<=MAX_TOTAL_NEW,"size");
    edits.push({path:m.path,kind:"substring",old:m.old,replacement:e.replacement});
    bindings.push(Object.freeze({anchor:e.anchor,path:m.path,start_byte:m.anchor.start_byte,end_byte:m.anchor.end_byte,
      old_sha:m.anchor.old_sha,replacement_sha:sha(e.replacement)}));
  }
  // Deterministic canonical output (fixed schema and key order); no worker-selected real path, old or kind.
  const expanded=Buffer.from(JSON.stringify({protocol:"compact-patch-v2",edits}),"utf8");
  req(expanded.length<=MAX_RESPONSE,"expanded-size");const expandedSha=sha(expanded);
  const compact=compilePatch({protocol:"compact-patch-v2",task_id:c.task_id,generation:c.generation,
    response_sha:expandedSha,response_format:"raw-json",allowed},bases,expanded.toString("base64"));
  req(compact.edits.length===bindings.length&&compact.recovered_count===0,"compiler-binding");
  for(let i=0;i<bindings.length;i++){
    const b=bindings[i],e=compact.edits[i];
    req(e.path===b.path&&e.kind==="substring"&&e.match==="strict"&&e.start_byte===b.start_byte&&
      e.end_byte===b.end_byte&&e.actual_old_sha===b.old_sha&&e.replacement_sha===b.replacement_sha,"compiler-binding");
  }
  return Object.freeze({status:"PRIVATE_PLAN_ONLY_NOT_APPLY_AUTHORITY",protocol:P,raw_response_sha:c.response_sha,
    expanded_response_sha:expandedSha,anchor_map_sha:mapSha,anchor_bindings:Object.freeze(bindings),compact_plan:compact});
}

/** Separate private visible-only protocol recovery candidate. This is NOT native/raw receipt,
 * and must be used only through separately opted-in trusted parent visible review.
 */
export interface LiteralAnchorCandidate {
  readonly recovered_response_sha:Digest;readonly recovered_response_bytes:number;
  readonly literal_bindings:readonly Readonly<{anchor:string;old_sha:Digest;replacement_sha:Digest}>[];
  readonly anchor_plan:AnchorPlan;
}
/** Never used by compileAnchorPatch's default strict ID path. */
export function compileVisibleLiteralAnchorCandidate(c:AnchorContract,bases:readonly BaseSnapshot[],visible_b64:string):LiteralAnchorCandidate{
  validateContract(c,bases);
  const raw=b64(visible_b64,MAX_RESPONSE);req(raw.length>0&&sha(raw)===c.response_sha,"response-identity");
  const text=decode(raw,MAX_RESPONSE);newline(text); // no physical mixed newlines in visible literal mode
  const proposed=parse(text,true);
  const {map,snapshots}=boundMap(c,bases);
  req(map.size===proposed.length,"missing-or-extra-anchor");
  const byLiteral=new Map<string,string>();
  for(const [anchorId,m] of map){
    // An ID-shaped old literal is indistinguishable from an explicit or guessed ID: refuse.
    req(!id(m.old)&&!byLiteral.has(m.old),"literal-ambiguity");
    const oldBytes=Buffer.from(m.old,"utf8");
    // Prior boundMap proves uniqueness anywhere in its own full authorized base.
    // Moreover reject occurrence ANYWHERE in every other supplied base, even outside its anchors.
    for(const snap of snapshots.values()){
      if(snap.base.path!==m.path)req(snap.bytes.indexOf(oldBytes)<0,"literal-ambiguity");
    }
    byLiteral.set(m.old,anchorId);
  }
  const seen=new Set<string>();
  const recovered:{anchor:string;replacement:string}[]=[];
  const bindings:LiteralAnchorCandidate["literal_bindings"][number][]=[];
  for(const e of proposed){
    req(!id(e.anchor),"literal-id-or-mixed");
    const anchorId=byLiteral.get(e.anchor);
    req(anchorId!==undefined&&!seen.has(anchorId),"unknown-or-duplicate-literal");seen.add(anchorId);
    // The sole parsed-field substitution is the ID. No trim/fuzzy/normalization of source or replacement.
    recovered.push({anchor:anchorId,replacement:e.replacement});
    bindings.push(Object.freeze({anchor:anchorId,old_sha:sha(e.anchor),replacement_sha:sha(e.replacement)}));
  }
  const recoveredBytes=Buffer.from(JSON.stringify({protocol:P,edits:recovered}),"utf8");
  req(recoveredBytes.length<=MAX_RESPONSE,"recovered-size");
  const recoveredSha=sha(recoveredBytes);req(recoveredSha!==c.response_sha,"literal-recovery-required");
  // Full existing strict ID -> compact compiler path again, from exact recovered bytes.
  const plan=compileAnchorPatch({...c,response_sha:recoveredSha},bases,recoveredBytes.toString("base64"));
  req(plan.raw_response_sha===recoveredSha&&plan.anchor_map_sha===c.anchor_map_sha&&
    plan.anchor_bindings.length===bindings.length,"compiler-binding");
  for(let i=0;i<bindings.length;i++){
    const b=bindings[i],p=plan.anchor_bindings[i];
    req(p.anchor===b.anchor&&p.old_sha===b.old_sha&&p.replacement_sha===b.replacement_sha,"replacement-byte-binding");
  }
  return Object.freeze({recovered_response_sha:recoveredSha,recovered_response_bytes:recoveredBytes.length,
    literal_bindings:Object.freeze(bindings),anchor_plan:plan});
}
