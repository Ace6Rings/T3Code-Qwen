// Measurement only: fixed numeric aggregates, never content, arbitrary role labels, tool names or credentials.
import * as NodeCrypto from "node:crypto";
const encoder = new TextEncoder();
const roleKeys = ["system", "developer", "user", "assistant", "tool", "function", "other"];
const known = new Set(roleKeys.slice(0, -1));
const maxBytes = 2 * 1024 * 1024;
const maxTrackedMessages = 256;
const maxMessages = 8192;
const maxTools = 4096;
const maxChunks = 4096;
const maxSessions = 64;
const maxInFlight = 2;
const defaultReadTimeoutMs = 50;
const utf8 = (value) => encoder.encode(JSON.stringify(value)).byteLength;
const fingerprint = (key, value) =>
  NodeCrypto.createHmac("sha256", key).update(value).digest("hex");

function inspect(value, requestBytes, key) {
  if (
    !value ||
    typeof value !== "object" ||
    !Array.isArray(value.messages) ||
    (value.tools !== undefined && !Array.isArray(value.tools))
  )
    return null;
  if (value.messages.length > maxMessages || (value.tools?.length ?? 0) > maxTools) return null;
  const roles = Object.fromEntries(
    roleKeys.map((role) => [role, { count: 0, serializedBytes: 0 }]),
  );
  const tracked = key && value.messages.length <= maxTrackedMessages;
  const messages = tracked ? [] : null;
  for (const message of value.messages) {
    if (!message || typeof message !== "object" || Array.isArray(message)) return null;
    const role = known.has(message.role) ? message.role : "other";
    const serialized = JSON.stringify(message);
    const bytes = encoder.encode(serialized).byteLength;
    roles[role].count++;
    roles[role].serializedBytes += bytes;
    if (messages) messages.push({ bytes, digest: fingerprint(key, serialized) });
  }
  const tools = value.tools ?? [];
  const audit = {
    requestBytes,
    messageCount: value.messages.length,
    roles,
    toolSchemaCount: tools.length,
    toolSchemaSerializedBytes: utf8(tools),
  };
  // Only the observer keeps keyed fingerprints, never the raw serialized messages.
  // Tool absence versus an explicit [] is distinct advisory context evidence.
  const snapshot = messages
    ? { messages, tools: fingerprint(key, JSON.stringify(value.tools ?? null)) }
    : null;
  return { audit, snapshot };
}
export function measureLocalPromptShape(value, requestBytes) {
  return inspect(value, requestBytes, null)?.audit ?? null;
}

// Clone only. A stalled request body must not tie optional instrumentation to
// the inference path indefinitely. Cancellation is intentionally not awaited:
// a tee branch's cancel can wait on the original, which is not consumed yet.
async function readAudit(request, timeoutMs, key) {
  if (
    request.bodyUsed ||
    !request.body ||
    request.signal.aborted ||
    !request.headers.get("content-type")?.includes("application/json")
  )
    return null;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) return null;
  let reader,
    timer,
    abandoned = false;
  try {
    reader = request.clone().body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let body = "",
      bytes = 0,
      chunks = 0;
    const started = performance.now();
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    const consume = async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (abandoned || request.signal.aborted || performance.now() - started >= timeoutMs)
            return null;
          if (done) break;
          bytes += value.byteLength;
          chunks++;
          if (bytes > maxBytes || chunks > maxChunks) return null;
          body += decoder.decode(value, { stream: true });
        }
        body += decoder.decode();
        if (declared !== null && bytes !== Number(declared)) return null;
        return inspect(JSON.parse(body), bytes, key);
      } catch {
        return null;
      }
    };
    const result = await Promise.race([consume(), deadline]);
    if (result === null) {
      abandoned = true;
      void reader.cancel().catch(() => {});
    }
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    try {
      reader?.releaseLock();
    } catch {
      /* measurement never alters inference */
    }
  }
}
export async function auditLocalRequestShape(request) {
  return (await readAudit(request, defaultReadTimeoutMs, null))?.audit ?? null;
}

/** Optional process-local observer. No stored prompt, cross-session comparison or cache control. */
export function createPromptAuditObserver() {
  const key = NodeCrypto.randomBytes(32);
  const sessions = new Map();
  let inFlight = 0,
    closed = false;
  return {
    async observe(sessionID, request) {
      if (closed || typeof sessionID !== "string" || !sessionID || sessionID.length > 256)
        return null;
      let state = sessions.get(sessionID);
      if (!state) {
        state = { revision: 0, active: 0, previous: null };
        if (sessions.size >= maxSessions) sessions.delete(sessions.keys().next().value);
        sessions.set(sessionID, state);
      }
      const revision = ++state.revision;
      if (inFlight >= maxInFlight || state.active > 0) {
        state.previous = null;
        return null;
      }
      inFlight++;
      state.active++;
      try {
        const result = await readAudit(request, defaultReadTimeoutMs, key);
        if (closed || sessions.get(sessionID) !== state || state.revision !== revision) return null;
        if (!result) {
          state.previous = null;
          return null;
        }
        const previous = state.previous,
          current = result.snapshot;
        state.previous = current;
        if (!previous || !current) return result.audit;
        let sharedMessages = 0,
          sharedMessageSerializedBytes = 0;
        while (
          sharedMessages < previous.messages.length &&
          sharedMessages < current.messages.length &&
          previous.messages[sharedMessages].digest === current.messages[sharedMessages].digest
        ) {
          sharedMessageSerializedBytes += current.messages[sharedMessages].bytes;
          sharedMessages++;
        }
        return {
          ...result.audit,
          prefix: {
            previousMessageCount: previous.messages.length,
            sharedMessages,
            sharedMessageSerializedBytes,
            toolSchemasUnchanged: previous.tools === current.tools ? 1 : 0,
          },
        };
      } finally {
        inFlight--;
        state.active--;
      }
    },
    clear() {
      closed = true;
      sessions.clear();
      key.fill(0);
    },
  };
}
