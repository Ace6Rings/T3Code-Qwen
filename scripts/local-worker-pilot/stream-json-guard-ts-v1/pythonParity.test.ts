import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Guard} from "./streamGuard.ts";
const cases=JSON.parse(readFileSync(new URL("./pythonParity.json",import.meta.url),"utf8")) as
  {hex:string;sizes:number[];outcomes:[string,string|null][]}[];
test("Python reviewed reference parity on all recorded synthetic chunks",()=>{
  assert.equal(cases.length,437);
  for(const [index,entry] of cases.entries()){
    const raw=Buffer.from(entry.hex,"hex"); const actual=[];let offset=0;
    const g=new Guard();
    for(const size of entry.sizes){
      const r=g.feed(raw.subarray(offset,offset+size));offset+=size;actual.push([r.status,r.reason]);
      if(r.status==="REJECT")break;
    }
    if(actual.at(-1)?.[0]!=="REJECT"){const r=g.finish();actual.push([r.status,r.reason]);}
    assert.deepEqual(actual,entry.outcomes,`case ${index}`);
  }
});
