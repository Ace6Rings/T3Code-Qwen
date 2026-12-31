/** Source-only advisory raw JSON worker guard. No I/O, transport, cancellation or authority. */
import { types } from "node:util";

export const LIMITS = Object.freeze({ bytes: 256 * 1024, depth: 32, keys: 4096, keyChars: 4096 });
type Reason = "invalid_json" | "duplicate_key" | "invalid_utf8" | "incomplete_json" |
  "depth_limit" | "byte_limit" | "key_limit" | "invalid_input" | "after_finish";
type Status = "PENDING" | "COMPLETE_PREFIX" | "VALID_SYNTAX" | "REJECT";
export type Observation = Readonly<{status: Status; reason: Reason | null; advisory_only: true}>;
const observation = (status:Status, reason:Reason|null=null):Observation =>
  Object.freeze({status,reason,advisory_only:true});
class Reject extends Error { readonly reason:Reason; constructor(reason:Reason){super(reason);this.reason=reason;} }
type Frame = {kind:"object"|"array";state:"first"|"key"|"colon"|"value"|"comma";keys:Set<string>};
const WS = " \t\r\n", HEX = "0123456789abcdefABCDEF", DIGIT = "0123456789";
const includes = (s:string,c:string) => c.length === 1 && s.includes(c);
const typedArrayPrototype=Object.getPrototypeOf(Uint8Array.prototype);
const byteLength=Object.getOwnPropertyDescriptor(typedArrayPrototype,"byteLength")!.get!;
const bufferOf=Object.getOwnPropertyDescriptor(typedArrayPrototype,"buffer")!.get!;
const fail = (r:Reason="invalid_json"):never => { throw new Reject(r); };
const bound = (value:number, limit:number):number => {
  if (!Number.isSafeInteger(value) || value < 1 || value > limit) throw new Error("invalid guard bounds");
  return value;
};
export class Guard {
  readonly #maxBytes:number; readonly #maxDepth:number; readonly #maxKeys:number;
  #bytes=0; #keys=0; #stack:Frame[]=[];
  #started=false; #done=false; #finished=false; #error:Reason|null=null;
  #mode:"string"|"literal"|"number"|null=null;
  #key=false; #string:string[]=[]; #escape=false; #hex=0; #literal=""; #num="";
  // Strict incremental Unicode scalar decoder; no lossy replacement and no BOM removal.
  #remain=0; #code=0; #min=0; #lo=0x80; #hi=0xbf;
  constructor(options:Readonly<{maxBytes?:number;maxDepth?:number;maxKeys?:number}>={}) {
    this.#maxBytes=bound(options.maxBytes===undefined?LIMITS.bytes:options.maxBytes,LIMITS.bytes);
    this.#maxDepth=bound(options.maxDepth===undefined?LIMITS.depth:options.maxDepth,LIMITS.depth);
    this.#maxKeys=bound(options.maxKeys===undefined?LIMITS.keys:options.maxKeys,LIMITS.keys);
    Object.freeze(this);
  }
  #push(kind:Frame["kind"]) {
    if(this.#stack.length>=this.#maxDepth) fail("depth_limit");
    this.#stack.push({kind,state:"first",keys:new Set()});
  }
  #completeValue() {
    if(!this.#stack.length) this.#done=true;
    else {
      const f=this.#stack[this.#stack.length-1]!;
      if(f.state!=="value") fail();
      f.state="comma";
    }
  }
  #close() { this.#stack.pop();this.#completeValue(); }
  #beginString(key:boolean) {
    this.#mode="string";this.#key=key;this.#string=['"'];this.#escape=false;this.#hex=0;
  }
  #stringChar(c:string) {
    this.#string.push(c);
    if(this.#hex) {
      if(!includes(HEX,c)) fail();
      this.#hex--;return;
    }
    if(this.#escape) {
      this.#escape=false;
      if(c==="u") this.#hex=4;
      else if(!includes('"\\/bfnrt',c)) fail();
      return;
    }
    if(c==="\\") this.#escape=true;
    else if(c==='"') {
      let decoded:string;
      try { decoded=JSON.parse(this.#string.join("")); } catch { return fail(); }
      let n=0;
      for(const ch of decoded) {
        const cp=ch.codePointAt(0)!;
        if(cp>=0xd800 && cp<=0xdfff) fail();
        n++;
      }
      this.#string=[];this.#mode=null;
      if(this.#key) {
        if(n>LIMITS.keyChars) fail("key_limit");
        const f=this.#stack[this.#stack.length-1]!;
        if(f.keys.has(decoded)) fail("duplicate_key");
        this.#keys++;
        if(this.#keys>this.#maxKeys) fail("key_limit");
        f.keys.add(decoded);f.state="colon";
      } else this.#completeValue();
    } else if(c.codePointAt(0)!<32) fail();
  }
  #valueStart(c:string) {
    if(c==="{") this.#push("object");
    else if(c==="[") this.#push("array");
    else if(c==='"') this.#beginString(false);
    else if(c==="t"||c==="f"||c==="n") {
      this.#mode="literal";this.#literal=c==="t"?"rue":c==="f"?"alse":"ull";
    } else if(c==="-"||includes(DIGIT,c)) {
      this.#mode="number";this.#num=c==="-"?"minus":c==="0"?"zero":"int";
    } else fail();
  }
  #numberChar(c:string):boolean {
    const state=this.#num;
    if(state==="minus") {
      if(includes(DIGIT,c)) {this.#num=c==="0"?"zero":"int";return true;}
    } else if(state==="zero"||state==="int") {
      if(state==="int"&&includes(DIGIT,c)) return true;
      if(c===".") {this.#num="dot";return true;}
      if(c==="e"||c==="E") {this.#num="exp";return true;}
    } else if(state==="dot"||state==="frac") {
      if(includes(DIGIT,c)){this.#num="frac";return true;}
      if(state==="frac"&&(c==="e"||c==="E")){this.#num="exp";return true;}
    } else if(state==="exp") {
      if(c==="+"||c==="-"){this.#num="exp_sign";return true;}
      if(includes(DIGIT,c)){this.#num="exp_digits";return true;}
    } else if(state==="exp_sign"||state==="exp_digits") {
      if(includes(DIGIT,c)){this.#num="exp_digits";return true;}
    }
    if((state==="zero"||state==="int"||state==="frac"||state==="exp_digits")&&includes(WS+",]}",c)){
      this.#mode=null;this.#completeValue();return false;
    }
    return fail();
  }
  #char(c:string) {
    if(this.#mode==="string"){this.#stringChar(c);return;}
    if(this.#mode==="literal"){
      if(!this.#literal||c!==this.#literal[0]) fail();
      this.#literal=this.#literal.slice(1);
      if(!this.#literal){this.#mode=null;this.#completeValue();}
      return;
    }
    if(this.#mode==="number"&&this.#numberChar(c))return;
    if(includes(WS,c))return;
    if(this.#done)fail();
    if(!this.#started){
      if(c!=="{")fail();
      this.#started=true;this.#push("object");return;
    }
    const f=this.#stack[this.#stack.length-1]!;
    if(f.kind==="object"){
      if(f.state==="first"||f.state==="key"){
        if(c==="}"&&f.state==="first")this.#close();
        else if(c==='"')this.#beginString(true);
        else fail();
      }else if(f.state==="colon"){
        if(c!==":")fail();f.state="value";
      }else if(f.state==="value")this.#valueStart(c);
      else if(f.state==="comma"){
        if(c==="}")this.#close();
        else if(c===",")f.state="key";
        else fail();
      }
    }else if(f.state==="first"||f.state==="value"){
      if(c==="]"&&f.state==="first")this.#close();
      else{f.state="value";this.#valueStart(c);}
    }else if(f.state==="comma"){
      if(c==="]")this.#close();
      else if(c===",")f.state="value";
      else fail();
    }
  }
  #byte(b:number){
    if(this.#remain){
      if(b<this.#lo||b>this.#hi)fail("invalid_utf8");
      this.#lo=0x80;this.#hi=0xbf;
      this.#code=(this.#code<<6)|(b&63);
      if(--this.#remain===0){
        const cp=this.#code;
        if(cp<this.#min||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff))fail("invalid_utf8");
        this.#char(String.fromCodePoint(cp));
      }
      return;
    }
    if(b<0x80){this.#char(String.fromCharCode(b));return;}
    if(b>=0xc2&&b<=0xdf){this.#remain=1;this.#code=b&31;this.#min=0x80;}
    else if(b>=0xe0&&b<=0xef){this.#remain=2;this.#code=b&15;this.#min=0x800;}
    else if(b>=0xf0&&b<=0xf4){this.#remain=3;this.#code=b&7;this.#min=0x10000;}
    else fail("invalid_utf8");
    this.#lo=b===0xe0?0xa0:b===0xf0?0x90:0x80;
    this.#hi=b===0xed?0x9f:b===0xf4?0x8f:0xbf;
    if(this.#mode!=="string"||this.#escape||this.#hex)fail();
  }
  #reject(reason:Reason):Observation {
    this.#error??=reason;this.#stack=[];this.#string=[];this.#remain=0;
    return observation("REJECT",this.#error);
  }
  feed(chunk:Uint8Array):Observation {
    if(this.#error!==null)return observation("REJECT",this.#error);
    if(this.#finished)return this.#reject("after_finish");
    if(types.isProxy(chunk)||!types.isUint8Array(chunk)||types.isSharedArrayBuffer(bufferOf.call(chunk)))
      return this.#reject("invalid_input");
    const length:number=byteLength.call(chunk);
    if(length>this.#maxBytes-this.#bytes)return this.#reject("byte_limit");
    this.#bytes+=length;
    try{for(let i=0;i<length;i++)this.#byte(chunk[i]!);}
    catch(e){if(e instanceof Reject)return this.#reject(e.reason);throw e;}
    return observation(this.#done?"COMPLETE_PREFIX":"PENDING");
  }
  finish():Observation{
    if(this.#error!==null)return observation("REJECT",this.#error);
    if(this.#finished)return observation("VALID_SYNTAX");
    if(this.#remain)return this.#reject("invalid_utf8");
    if(!this.#done||this.#mode!==null)return this.#reject("incomplete_json");
    this.#finished=true;return observation("VALID_SYNTAX");
  }
}
