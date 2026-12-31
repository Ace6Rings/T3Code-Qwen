/** Source-only strict UTF-16 visible text to UTF-8 adapter for a single machine stream. */
import { createHash, type Hash } from "node:crypto";
const MAX=256*1024;
type Reason="invalid_input"|"unpaired_surrogate"|"unit_limit"|"byte_limit"|"missing_final"|"final_mismatch"|"after_finish";
type Rejected=Readonly<{status:"REJECT";reason:Reason;advisory_only:true}>;
type Chunk=Readonly<{status:"CHUNK";bytes:Uint8Array;advisory_only:true}>;
type Finished=Readonly<{status:"COMPLETE";byteCount:number;sha256:string;finalCompared:boolean;advisory_only:true}>;
const isHigh=(n:number)=>n>=0xd800&&n<=0xdbff;
const isLow=(n:number)=>n>=0xdc00&&n<=0xdfff;
function scan(text:string,allowTrailingHigh:boolean):{ok:true;end:number;pending:string}|{ok:false}{
  for(let i=0;i<text.length;i++){
    const n=text.charCodeAt(i);
    if(isLow(n))return {ok:false};
    if(isHigh(n)){
      if(i+1===text.length)return allowTrailingHigh?{ok:true,end:i,pending:text[i]!}:{ok:false};
      if(!isLow(text.charCodeAt(i+1)))return {ok:false};
      i++;
    }
  }
  return {ok:true,end:text.length,pending:""};
}
function limit(value:number|undefined):number{
  if(value===undefined)return MAX;
  if(!Number.isSafeInteger(value)||value<1||value>MAX)throw new Error("invalid encoder bounds");
  return value;
}
export class VisibleUtf8 {
  readonly #maxUnits:number; readonly #maxBytes:number; readonly #requireFinal:boolean;
  #units=0;#bytes=0;#pending="";#hash:Hash|null=createHash("sha256");#reason:Reason|null=null;#finished=false;
  constructor(options:Readonly<{maxUnits?:number;maxBytes?:number;requireFinal?:boolean}>={}){
    this.#maxUnits=limit(options.maxUnits);this.#maxBytes=limit(options.maxBytes);
    const required=options.requireFinal===undefined?false:options.requireFinal;
    if(typeof required!=="boolean")throw new Error("invalid final expectation");
    this.#requireFinal=required;Object.freeze(this);
  }
  #reject(reason:Reason):Rejected{
    this.#reason??=reason;this.#pending="";this.#hash=null;
    return Object.freeze({status:"REJECT",reason:this.#reason,advisory_only:true});
  }
  /** Only validated and lossless bytes from this chunk; may be empty while a high surrogate is pending. */
  push(text:string):Chunk|Rejected{
    if(this.#reason!==null)return this.#reject(this.#reason);
    if(this.#finished)return this.#reject("after_finish");
    if(typeof text!=="string")return this.#reject("invalid_input");
    if(text.length>this.#maxUnits-this.#units)return this.#reject("unit_limit");
    const joined=this.#pending+text;
    const valid=scan(joined,true);
    if(!valid.ok)return this.#reject("unpaired_surrogate");
    const complete=joined.slice(0,valid.end);
    const n=Buffer.byteLength(complete,"utf8");
    if(n>this.#maxBytes-this.#bytes)return this.#reject("byte_limit");
    const bytes=Buffer.from(complete,"utf8");
    this.#hash!.update(bytes);this.#units+=text.length;this.#bytes+=n;this.#pending=valid.pending;
    return Object.freeze({status:"CHUNK",bytes,advisory_only:true});
  }
  /** Compare whole authoritative text if required or supplied. Never append text-end to the stream. */
  finish(finalText?:string):Finished|Rejected{
    if(this.#reason!==null)return this.#reject(this.#reason);
    if(this.#finished)return this.#reject("after_finish");
    if(this.#pending)return this.#reject("unpaired_surrogate");
    if(finalText===undefined&&this.#requireFinal)return this.#reject("missing_final");
    const digest=this.#hash!.digest("hex");this.#hash=null;
    if(finalText!==undefined){
      if(typeof finalText!=="string")return this.#reject("invalid_input");
      if(finalText.length>this.#maxUnits)return this.#reject("unit_limit");
      if(!scan(finalText,false).ok)return this.#reject("unpaired_surrogate");
      const n=Buffer.byteLength(finalText,"utf8");
      if(n>this.#maxBytes)return this.#reject("byte_limit");
      const finalDigest=createHash("sha256").update(finalText,"utf8").digest("hex");
      if(n!==this.#bytes||digest!==finalDigest)return this.#reject("final_mismatch");
    }
    this.#finished=true;
    return Object.freeze({status:"COMPLETE",byteCount:this.#bytes,sha256:digest,
      finalCompared:finalText!==undefined,advisory_only:true});
  }
}
