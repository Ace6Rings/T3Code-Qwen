// Measurement-only. Returns fixed numeric aggregates, never content, role labels, tool names or credentials.
const encoder = new TextEncoder();
const roleKeys = ['system','developer','user','assistant','tool','function','other'];
const known = new Set(roleKeys.slice(0,-1));
const maxBytes = 2 * 1024 * 1024;
const utf8 = value => encoder.encode(JSON.stringify(value)).byteLength;
// Repeated visible transcript is an advisory, not authoritative execution evidence.
// Do not retain, hash or log input/result content, names, IDs or paths. Exact raw
// string equality avoids fuzzy matching; unknown/multi-call/changed result is not a hit.
const loopReadNames=new Set(['read','list','grep','glob']);
export function measureRepeatedReadTail(messages) {
  const pairs=[], seen=new Set();
  for(let i=messages.length-1;i>=1&&pairs.length<9;i-=2){
    const tool=messages[i], assistant=messages[i-1];
    if(tool?.role!=='tool'||assistant?.role!=='assistant'||!Array.isArray(assistant.tool_calls)||assistant.tool_calls.length!==1)break;
    const call=assistant.tool_calls[0], id=call?.id, fn=call?.function;
    if(call?.type!=='function'||typeof id!=='string'||!id.length||id.length>256||seen.has(id)||tool.tool_call_id!==id||!loopReadNames.has(fn?.name)||typeof fn.arguments!=='string'||typeof tool.content!=='string'||tool.error!==undefined||tool.isError===true||tool.truncated===true)break;
    // Unparseable/nonobject arguments are not a supported read observation.
    try { const args=JSON.parse(fn.arguments); if(!args||typeof args!=='object'||Array.isArray(args))break; } catch { break; }
    seen.add(id);pairs.push([fn.name,fn.arguments,tool.content]);
  }
  for(let period=1;period<=3;period++){
    const count=period*3;
    if(pairs.length>=count&&pairs.slice(0,count).every((p,i)=>p.every((part,j)=>part===pairs[i%period][j])))return {period,repetitions:3,receiptCount:count};
  }
  return {period:0,repetitions:0,receiptCount:0};
}
export function measureLocalPromptShape(value, requestBytes, options={}) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.messages) || (value.tools !== undefined && !Array.isArray(value.tools))) return null;
  const roles = Object.fromEntries(roleKeys.map(role=>[role,{count:0,serializedBytes:0}]));
  for (const message of value.messages) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
    const role = known.has(message.role) ? message.role : 'other';
    roles[role].count++;
    roles[role].serializedBytes += utf8(message);
  }
  const tools = value.tools ?? [];
  return {requestBytes, messageCount:value.messages.length, roles, toolSchemaCount:tools.length, toolSchemaSerializedBytes:utf8(tools), ...(options.loopAdvisory===true ? {repeatedReadTail:measureRepeatedReadTail(value.messages)} : {})};
}
// Clone only, never replace original request. Bound temporary payload parsing and do not print error strings.
export async function auditLocalRequestShape(request, options={}) {
  if (request.bodyUsed || !request.body || !request.headers.get('content-type')?.includes('application/json')) return null;
  const declared=request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared)>maxBytes)) return null;
  let reader;
  try {
    reader=request.clone().body.getReader();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let body='', bytes=0;
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>maxBytes) { void reader.cancel().catch(()=>{}); return null; }
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
    if (declared!==null && bytes!==Number(declared)) return null;
    return measureLocalPromptShape(JSON.parse(body),bytes,options);
  } catch { return null; }
  finally { try { reader?.releaseLock(); } catch { /* measurement never alters inference */ } }
}
