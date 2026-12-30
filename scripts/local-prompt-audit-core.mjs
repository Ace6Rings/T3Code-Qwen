// Measurement-only. Returns fixed numeric aggregates, never content, role labels, tool names or credentials.
const encoder = new TextEncoder();
const roleKeys = ['system','developer','user','assistant','tool','function','other'];
const known = new Set(roleKeys.slice(0,-1));
const maxBytes = 2 * 1024 * 1024;
const utf8 = value => encoder.encode(JSON.stringify(value)).byteLength;
export function measureLocalPromptShape(value, requestBytes) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.messages) || (value.tools !== undefined && !Array.isArray(value.tools))) return null;
  const roles = Object.fromEntries(roleKeys.map(role=>[role,{count:0,serializedBytes:0}]));
  for (const message of value.messages) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
    const role = known.has(message.role) ? message.role : 'other';
    roles[role].count++;
    roles[role].serializedBytes += utf8(message);
  }
  const tools = value.tools ?? [];
  return {requestBytes, messageCount:value.messages.length, roles, toolSchemaCount:tools.length, toolSchemaSerializedBytes:utf8(tools)};
}
// Clone only, never replace original request. Bound temporary payload parsing and do not print error strings.
export async function auditLocalRequestShape(request) {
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
    return measureLocalPromptShape(JSON.parse(body),bytes);
  } catch { return null; }
  finally { try { reader?.releaseLock(); } catch { /* measurement never alters inference */ } }
}
