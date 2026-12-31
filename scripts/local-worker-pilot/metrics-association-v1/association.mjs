// Source-only exact native HTTP Request association, no payload/telemetry reads.
// For the optional metrics observer, the only returned value is requestStartedAt.
const MAX_ENDPOINT_LENGTH = 2048;
const MAX_CONTENT_TYPE_LENGTH = 256;
const requestURLGetter = Object.getOwnPropertyDescriptor(Request.prototype, "url").get;
const responseStatusGetter = Object.getOwnPropertyDescriptor(Response.prototype, "status").get;
const bounded = (x) => typeof x === "string" && x.length > 0 && x.length <= 256;
const validMonotonic = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0;
const validEpoch = (x) => Number.isSafeInteger(x) && x >= 0;
const validVariant = (x) => x === undefined || bounded(x);
function isRequest(value) {
  try { return typeof requestURLGetter.call(value) === "string"; } catch { return false; }
}
function isResponse(value) {
  try { return typeof responseStatusGetter.call(value) === "number"; } catch { return false; }
}

export function createRequestAssociation({
  endpoint, providerID, modelID,
  epochNow = () => Date.now(),
  monotonicNow = () => performance.now(),
  maxAgeMs = 300_000,
  maxPending = 128,
  maxClockSkewMs = 100,
} = {}) {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH)
    throw new TypeError("Invalid exact local association endpoint");
  const target = new URL(endpoint);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" ||
      !target.port || target.pathname !== "/v1/chat/completions" ||
      target.username || target.password || target.search || target.hash ||
      target.href.length > MAX_ENDPOINT_LENGTH ||
      !bounded(providerID) || !bounded(modelID) ||
      !validMonotonic(maxAgeMs) || maxAgeMs === 0 || maxAgeMs > 86_400_000 ||
      !Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > 1024 ||
      !validMonotonic(maxClockSkewMs) || maxClockSkewMs > 1000 ||
      typeof epochNow !== "function" || typeof monotonicNow !== "function" || typeof WeakRef !== "function")
    throw new TypeError("Invalid exact local association configuration");

  const expectedURL = target.href;
  const pending = new WeakMap();
  const seen = new WeakSet();
  const active = new Map(); // bounded weak refs; no strong Request or Response references
  let lastMono = -1;
  let lastEpochSample = null;
  let clockFailed = false;

  function drop(req) {
    const item = pending.get(req);
    if (item) {
      pending.delete(req);
      active.delete(item.id);
    }
  }
  function clear() {
    for (const entry of active.values()) {
      const req = entry.ref.deref();
      if (req) pending.delete(req);
    }
    active.clear();
  }
  function poisonClock() {
    clockFailed = true;
    clear();
    return null;
  }
  function monoTime() {
    if (clockFailed) return null;
    let t;
    try { t = monotonicNow(); } catch { t = NaN; }
    if (!validMonotonic(t) || t < lastMono) return poisonClock();
    lastMono = t;
    return t;
  }
  function epochTime(t) {
    if (clockFailed) return null;
    let epoch;
    try { epoch = epochNow(); } catch { epoch = NaN; }
    if (!validEpoch(epoch)) return poisonClock();
    if (lastEpochSample) {
      const wallDelta = epoch - lastEpochSample.epoch;
      const monoDelta = t - lastEpochSample.mono;
      if (wallDelta < 0 || Math.abs(wallDelta - monoDelta) > maxClockSkewMs)
        return poisonClock();
    }
    lastEpochSample = { epoch, mono: t };
    return epoch;
  }
  function reap(t) {
    for (const [id, entry] of active) {
      const req = entry.ref.deref();
      if (!req) active.delete(id);
      else if (t - entry.startedMono > maxAgeMs) drop(req);
    }
  }
  // Snapshot exact current variant, including absent (undefined).
  // All configured-model variants are supported; no default/alias fallback.
  function scope(event, req) {
    if (!isRequest(req) || req.url !== expectedURL || req.method !== "POST" || req.signal.aborted ||
        event.kind !== "primary") return null;
    const model = event.model;
    const sessionID = event.sessionID;
    const agent = event.agent;
    if (!model || model.providerID !== providerID || model.id !== modelID ||
        !bounded(sessionID) || !bounded(agent)) return null;
    const variant = model.variant;
    if (!validVariant(variant)) return null;
    return { sessionID, agent, variant };
  }
  function eligibleResponse(event) {
    const res = event.response;
    // Preserve the existing plugin URL gate. Constructed Response.url can
    // be empty even on a native path; unknown provenance is intentionally omitted.
    if (!isResponse(res) || res.url !== expectedURL || !res.ok ||
        res.status === 204 || res.status === 205) return false;
    const ct = res.headers.get("content-type");
    return typeof ct === "string" && ct.length <= MAX_CONTENT_TYPE_LENGTH &&
      ct.split(";", 1)[0].trim().toLowerCase() === "text/event-stream";
  }
  function start(event) {
    let req;
    try {
      req = event?.request;
      if (!isRequest(req)) return false;
      if (seen.has(req)) {
        drop(req);
        return false;
      }
      seen.add(req);
      const current = scope(event, req);
      if (!current || event.response !== undefined) return false;
      const t = monoTime();
      if (t === null) return false;
      reap(t);
      if (active.size >= maxPending) return false;
      // Capture actual epoch only after scope, identity, TTL and capacity gates.
      const requestStartedAt = epochTime(t);
      if (requestStartedAt === null) return false;
      const id = Symbol();
      const entry = { id, ...current, startedMono: t, requestStartedAt };
      pending.set(req, entry);
      active.set(id, { ref: new WeakRef(req), startedMono: t, sessionID: current.sessionID });
      return true;
    } catch {
      if (isRequest(req)) drop(req);
      return false;
    }
  }
  function finish(event) {
    let req;
    try {
      req = event?.request;
      if (!isRequest(req)) return null;
      const item = pending.get(req);
      drop(req); // one-use even if later gates fail
      seen.add(req);
      if (!item) return null;
      const current = scope(event, req);
      if (!current || item.sessionID !== current.sessionID || item.agent !== current.agent ||
          item.variant !== current.variant || !eligibleResponse(event)) return null;
      const t = monoTime();
      if (t === null || t < item.startedMono || t - item.startedMono > maxAgeMs) return null;
      reap(t);
      const epoch = epochTime(t);
      if (epoch === null) return null;
      // Compare with actual captured start as well as previous clock pair.
      if (epoch < item.requestStartedAt ||
          Math.abs((epoch - item.requestStartedAt) - (t - item.startedMono)) > maxClockSkewMs)
        return poisonClock();
      // Preserve actual epoch timestamp, never compute it from durations.
      return item.requestStartedAt;
    } catch {
      if (isRequest(req)) drop(req);
      return null;
    }
  }
  function cancel(req) {
    if (!isRequest(req)) return;
    seen.add(req);
    drop(req);
  }
  function invalidateSession(sessionID) {
    if (!bounded(sessionID)) return false;
    for (const [id, entry] of active) {
      const req = entry.ref.deref();
      if (!req) active.delete(id);
      else if (entry.sessionID === sessionID) drop(req);
    }
    return true;
  }
  return Object.freeze({ start, finish, cancel, invalidateSession, clear });
}
