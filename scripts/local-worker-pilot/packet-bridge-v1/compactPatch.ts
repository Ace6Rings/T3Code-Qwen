/** Pure exact compact patch validator. No file, command, model or network I/O. */
import {createHash} from "node:crypto";
import {types,TextDecoder} from "node:util";

const MAX_RESPONSE=65536, MAX_FILE=2*1024*1024, MAX_OLD=12288, MAX_NEW=32768;
const MAX_EDITS=8, MAX_TOTAL_NEW=49152, MAX_FILES=4, MAX_TOTAL_FILE_BYTES=4*1024*1024;
const PROTOCOL="compact-patch-v2" as const;
type Digest=string;
export interface FileAuthority {
  readonly path:string; readonly base_sha:Digest; readonly indent_recovery:boolean;
  readonly newline_for_no_eol:"lf"|"crlf"|null;
  readonly allowed_old_sha:readonly Digest[]|null; // optional exact actual-anchor scope
}
export interface Contract {
  readonly protocol:typeof PROTOCOL;readonly task_id:string; readonly generation:Digest; readonly response_sha:Digest;
  readonly response_format:"raw-json"|"fenced-json"; readonly allowed:readonly FileAuthority[];
}
export interface BaseSnapshot {readonly path:string;readonly sha256:Digest;readonly bytes_b64:string}
export interface EditResult {
  readonly path:string;readonly kind:"line"|"substring";readonly match:"strict"|"indent-recovered";
  readonly start_byte:number;readonly end_byte:number;
  readonly actual_old_sha:Digest;readonly replacement_sha:Digest;
}
export interface CandidateFile {
  readonly path:string;readonly base_sha:Digest;readonly candidate_sha:Digest;readonly bytes_b64:string;
}
export interface PatchPlan {
  readonly protocol:typeof PROTOCOL;readonly task_id:string;readonly generation:Digest;readonly contract_sha:Digest;readonly response_sha:Digest;
  readonly files:readonly CandidateFile[];readonly base_manifest_sha:Digest;readonly candidate_manifest_sha:Digest;
  readonly edits:readonly EditResult[];readonly strict_count:number;readonly recovered_count:number;readonly plan_sha:Digest;
}
export class PatchError extends Error{readonly code:string;constructor(code:string){super(code);this.name="PatchError";this.code=code;}}
function req(ok:unknown,code="schema"):asserts ok{if(!ok)throw new PatchError(code);}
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
function id(x:unknown):asserts x is string{
  req(typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)&&!/[\r\n]/.test(x),"identity");
}
function digest(x:unknown):asserts x is Digest{
  req(typeof x==="string"&&x.length===64&&/^[a-f0-9]{64}$/.test(x),"identity");
}
function safePath(x:unknown):asserts x is string{
  req(typeof x==="string"&&x.length>0&&x.length<=240,"scope");
  const parts=x.split("/");req(parts.length<=12,"scope");
  for(const p of parts){
    req(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(p)&&!/[\r\n]/.test(p)&&!p.endsWith("."),"scope");
    req(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(p.split(".")[0]),"scope");
  }
}
function canonical(x:unknown):string{
  if(x===null||["string","boolean","number"].includes(typeof x))return JSON.stringify(x);
  if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
  const o=x as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
}
function sha(x:Uint8Array|string):Digest{return createHash("sha256").update(x).digest("hex");}
function hash(x:unknown):Digest{return sha(canonical(x));}
function freeze<T>(x:T):T{if(x!==null&&typeof x==="object"){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
function strictText(x:unknown,max:number,nonempty:boolean):asserts x is string {
  req(typeof x==="string"&&x.isWellFormed()&&Buffer.byteLength(x)<=max&&(!nonempty||x.length>0),"size-or-text");
  req(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x),"text");
  req(!/\r(?!\n)/.test(x),"newline");
}
function decodeB64(x:unknown,max:number):Buffer{
  req(typeof x==="string"&&x.length<=Math.ceil(max/3)*4&&x.length%4===0,"size");
  const b=Buffer.from(x,"base64");req(b.length<=max&&b.toString("base64")===x,"encoding");return b;
}
function decode(b:Buffer,max:number):string{
  let s:string;
  try{s=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(b);}
  catch{throw new PatchError("encoding");}
  strictText(s,max,false);req(Buffer.from(s,"utf8").equals(b),"encoding");return s;
}
function contract(x:unknown):asserts x is Contract{
  obj(x,["protocol","task_id","generation","response_sha","response_format","allowed"]);req(x.protocol===PROTOCOL,"protocol");id(x.task_id);digest(x.generation);digest(x.response_sha);
  req(x.response_format==="raw-json"||x.response_format==="fenced-json","format");
  arr(x.allowed,MAX_FILES,1);const seen=new Set<string>();
  for(const a of x.allowed){
    obj(a,["path","base_sha","indent_recovery","newline_for_no_eol","allowed_old_sha"]);safePath(a.path);digest(a.base_sha);
    req(typeof a.indent_recovery==="boolean"&&(a.newline_for_no_eol===null||a.newline_for_no_eol==="lf"||a.newline_for_no_eol==="crlf"),"authority");
    if(a.allowed_old_sha!==null){arr(a.allowed_old_sha,MAX_EDITS,1);for(const h of a.allowed_old_sha)digest(h);
      req(new Set(a.allowed_old_sha).size===a.allowed_old_sha.length,"scope");}
    req(!seen.has(a.path.toLowerCase()),"scope");seen.add(a.path.toLowerCase());
  }
}
/** Restricted JSON grammar: objects, arrays and strings only, sufficient for schema.
 * String tokens are decoded by native JSON parser; duplicate decoded keys reject. */
function parseJson(raw:string):unknown{
  let i=0,nodes=0;
  const ws=()=>{while(i<raw.length&&/[ \t\r\n]/.test(raw[i]))i++;};
  function string():string{
    req(raw[i]==='"',"json");const start=i++;
    while(i<raw.length){
      const ch=raw[i++];
      if(ch==='"'){
        let parsed:unknown;try{parsed=JSON.parse(raw.slice(start,i));}catch{throw new PatchError("json");}
        req(typeof parsed==="string"&&parsed.isWellFormed(),"json");return parsed;
      }
      if(ch==="\\"){req(i<raw.length,"json");i++;}
      else req(ch.charCodeAt(0)>=32,"json");
    }
    throw new PatchError("json");
  }
  function value(depth:number):unknown {
    req(depth<=8&&++nodes<=128,"json-size");ws();
    if(raw[i]==='"')return string();
    if(raw[i]==="["){
      i++;ws();const a:unknown[]=[];
      if(raw[i]==="]"){i++;return a;}
      while(true){a.push(value(depth+1));ws();if(raw[i]==="]"){i++;return a;}req(raw[i]===",","json");i++;}
    }
    if(raw[i]==="{"){
      i++;ws();const o:Record<string,unknown>=Object.create(null);const seen=new Set<string>();
      if(raw[i]==="}"){i++;return o;}
      while(true){ws();const k=string();req(!seen.has(k),"duplicate-key");seen.add(k);ws();
        req(raw[i]===":","json");i++;o[k]=value(depth+1);ws();if(raw[i]==="}"){i++;return o;}
        req(raw[i]===",","json");i++;}
    }
    throw new PatchError("json");
  }
  const result=value(0);ws();req(i===raw.length,"json");return result;
}
function responseBody(raw:Buffer,format:Contract["response_format"]):unknown{
  let s=decode(raw,MAX_RESPONSE);
  if(format==="fenced-json"){
    const fence="`".repeat(3);
    const nl=s.startsWith(fence+"json\r\n")?"\r\n":"\n";
    const start=fence+"json"+nl,end=nl+fence;
    if(s.endsWith(nl))s=s.slice(0,-nl.length);
    req(s.startsWith(start)&&s.endsWith(end),"format");
    s=s.slice(start.length,-end.length);req(!s.includes(fence),"format");
  }
  return parseJson(s);
}
interface Edit {path:string;kind:"line"|"substring";old:string;replacement:string}
function edits(x:unknown):readonly Edit[]{
  obj(x,["protocol","edits"]);req(x.protocol===PROTOCOL,"protocol");arr(x.edits,MAX_EDITS,1);let total=0;const out:Edit[]=[];
  for(const e of x.edits){
    obj(e,["path","kind","old","replacement"]);safePath(e.path);req(e.kind==="line"||e.kind==="substring","kind");
    strictText(e.old,MAX_OLD,true);strictText(e.replacement,MAX_NEW,false);
    if(e.kind==="line"){
      req(!e.old.includes("\n")&&e.old.trim().length>0,"line");
      req(!e.replacement.endsWith("\n"),"line");
    }
    total+=Buffer.byteLength(e.replacement);req(total<=MAX_TOTAL_NEW,"size");
    out.push({path:e.path,kind:e.kind,old:e.old,replacement:e.replacement});
  }
  return out;
}
/** Additive bridge seam; reuse exact v2 strict decoder before neutral path translation. */
export function decodeCompactResponse(response_b64:string,response_sha:Digest,format:Contract["response_format"]):readonly Readonly<Edit>[]{
  digest(response_sha);req(format==="raw-json"||format==="fenced-json","format");
  const raw=decodeB64(response_b64,MAX_RESPONSE);req(raw.length>0&&sha(raw)===response_sha,"response-identity");
  return freeze(edits(responseBody(raw,format)));
}
interface Source {authority:FileAuthority;text:string;newline:string|null;base_sha:Digest}
function newlineFor(s:string,a:FileAuthority):string|null{
  const crlf=s.includes("\r\n"),lf=/(^|[^\r])\n/.test(s);
  req(!(crlf&&lf),"mixed-newlines");
  if(crlf||lf)return crlf?"\r\n":"\n";
  return a.newline_for_no_eol===null?null:a.newline_for_no_eol==="lf"?"\n":"\r\n";
}
interface Line {start:number;end:number;text:string}
function* lines(s:string):Iterable<Line>{
  let at=0;
  while(at<s.length){const found=s.indexOf("\n",at),stop=found<0?s.length:found;
    const end=found>=0&&stop>at&&s[stop-1]==="\r"?stop-1:stop;
    yield {start:at,end,text:s.slice(at,end)};at=found<0?s.length:found+1;}
}
function lead(s:string){return /^[ \t]*/.exec(s)![0];}
function indent(s:string,old:string,actual:string):string{
  const from=lead(old),to=lead(actual);
  return s.split("\n").map(line=>{
    if(line==="")return line;
    req(line.startsWith(from),"indent-replacement");
    return to+line.slice(from.length);
  }).join("\n");
}
interface Located {start:number;end:number;replacement:string;result:EditResult}
function locate(src:Source,e:Edit):Located{
  let start:number,end:number,matched:"strict"|"indent-recovered"="strict";
  if(e.kind==="substring"){
    start=src.text.indexOf(e.old);req(start>=0,"anchor-not-found");
    req(src.text.indexOf(e.old,start+1)<0,"ambiguous-anchor");end=start+e.old.length;
  }else{
    // Stream line records: keep only one candidate and capped counts.
    const body=e.old.slice(lead(e.old).length);
    let exact:Line|undefined,recovered:Line|undefined,exactCount=0,recoveryCount=0;
    for(const l of lines(src.text)){
      if(l.text===e.old){exact=l;exactCount++;if(exactCount>1)throw new PatchError("ambiguous-anchor");}
      if(src.authority.indent_recovery&&l.text.slice(lead(l.text).length)===body){
        recovered=l;recoveryCount=Math.min(2,recoveryCount+1);
      }
    }
    let match=exact;
    if(!match){
      req(src.authority.indent_recovery,"anchor-not-found");
      req(recoveryCount>0,"anchor-not-found");req(recoveryCount===1,"ambiguous-anchor");
      match=recovered;matched="indent-recovered";
    }
    req(match,"anchor-not-found");
    start=match.start;end=match.end;
  }
  const splitsCrlf=(at:number)=>at>0&&at<src.text.length&&src.text[at-1]==="\r"&&src.text[at]==="\n";
  req(!splitsCrlf(start)&&!splitsCrlf(end),"newline-boundary");
  const old=src.text.slice(start,end);
  req(src.authority.allowed_old_sha===null||src.authority.allowed_old_sha.includes(sha(old)),"anchor-scope");
  let replacement=e.replacement.replaceAll("\r\n","\n");
  if(matched==="indent-recovered")replacement=indent(replacement,e.old,old);
  if(replacement.includes("\n")){req(src.newline!==null,"newline-unknown");replacement=replacement.replaceAll("\n",src.newline);}
  strictText(replacement,MAX_NEW,false);req(replacement!==old,"noop");
  const start_byte=Buffer.byteLength(src.text.slice(0,start)),end_byte=start_byte+Buffer.byteLength(old);
  return {start,end,replacement,result:{path:e.path,kind:e.kind,match:matched,start_byte,end_byte,
      actual_old_sha:sha(old),replacement_sha:sha(replacement)}};
}

export function compilePatch(c:Contract,bases:readonly BaseSnapshot[],response_b64:string):PatchPlan{
  contract(c);arr(bases,MAX_FILES,1);req(bases.length===c.allowed.length,"scope");
  const authorities=new Map(c.allowed.map(a=>[a.path,a])),sources=new Map<string,Source>();
  let aggregateBase=0;
  for(const b of bases){
    obj(b,["path","sha256","bytes_b64"]);safePath(b.path);digest(b.sha256);
    const a=authorities.get(b.path);req(a&&!sources.has(b.path),"scope");
    const raw=decodeB64(b.bytes_b64,MAX_FILE);req(sha(raw)===b.sha256&&b.sha256===a.base_sha,"stale-base");
    aggregateBase+=raw.length;req(aggregateBase<=MAX_TOTAL_FILE_BYTES,"aggregate-base-size");
    const text=decode(raw,MAX_FILE);
    sources.set(b.path,{authority:a,text,newline:newlineFor(text,a),base_sha:b.sha256});
  }
  req(sources.size===authorities.size,"scope");
  const raw=decodeB64(response_b64,MAX_RESPONSE);req(raw.length>0&&sha(raw)===c.response_sha,"response-identity");
  const proposed=edits(responseBody(raw,c.response_format)),grouped=new Map<string,Located[]>(),results:EditResult[]=[];
  let total=0;
  for(const e of proposed){
    const src=sources.get(e.path);req(src,"scope");
    const l=locate(src,e);total+=Buffer.byteLength(l.replacement);req(total<=MAX_TOTAL_NEW,"size");
    const list=grouped.get(e.path)??[];
    req(list.every(p=>l.end<=p.start||l.start>=p.end),"overlap");list.push(l);grouped.set(e.path,list);results.push(l.result);
  }
  const paths=[...sources.keys()].sort(),files:CandidateFile[]=[],baseManifest:Record<string,string>=Object.create(null),
    candidateManifest:Record<string,string>=Object.create(null);
  let aggregateCandidate=0;
  for(const path of paths){
    const src=sources.get(path)!;let candidate=src.text;
    for(const l of (grouped.get(path)??[]).sort((a,b)=>b.start-a.start))
      candidate=candidate.slice(0,l.start)+l.replacement+candidate.slice(l.end);
    strictText(candidate,MAX_FILE,false);
    const finalNewline=newlineFor(candidate,src.authority);
    if(candidate.includes("\n"))req(finalNewline===src.newline,"newline-style");
    const bytes=Buffer.from(candidate,"utf8");req(bytes.length<=MAX_FILE,"size");
    aggregateCandidate+=bytes.length;req(aggregateCandidate<=MAX_TOTAL_FILE_BYTES,"aggregate-candidate-size");
    const next=sha(bytes);baseManifest[path]=src.base_sha;candidateManifest[path]=next;
    if(grouped.has(path)){req(next!==src.base_sha,"noop");files.push({path,base_sha:src.base_sha,candidate_sha:next,bytes_b64:bytes.toString("base64")});}
  }
  req(files.length>0,"noop");
  const recovered=results.filter(x=>x.match==="indent-recovered").length;
  const partial={protocol:PROTOCOL,task_id:c.task_id,generation:c.generation,contract_sha:hash(c),response_sha:sha(raw),files,
    base_manifest_sha:hash(baseManifest),candidate_manifest_sha:hash(candidateManifest),
    edits:results,strict_count:results.length-recovered,recovered_count:recovered};
  return freeze({...partial,plan_sha:hash(partial)});
}
