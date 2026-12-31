# Request association for the optional local-generation-metrics plugin

Review-only injected helper, replacing the plugin's sessionID-keyed pending map. No live install, external requests, native SSE parser changes, new telemetry fields, payload reads or logging. Dependencies: Node-compatible native WHATWG Request, Response, WeakMap, WeakSet, WeakRef; no packages. Test with `node --test association.test.mjs`.

## Exact association

- Scope is the existing exact HTTP 127.0.0.1 endpoint with explicit port and `/v1/chat/completions`, fixed provider/model ID, primary kind, POST, session and agent. Endpoint string cap 2,048 before parsing, content-type cap 256 before split. Every caller-selected valid variant is accepted at start, including unspecified (undefined); finish must match the captured variant exactly. No implicit default/variant substitution, and no variant added to the existing payload.
- Use exact Request object identity and bounded weak index, rather than a session queue. Invalidate duplicate/reused objects, consume finish once even on failed eligibility, discard stale/unmatched/replaced/aborted/wrong-scope/failed responses. Retry or trusted cancellation without exact object invalidates matching session pending requests only, never pairs by session. Expire monotonically and enforce one global capacity. Native internal-slot checks reject revoked/forged objects without throwing, and event getters are contained.
- On admitted start only, capture the actual numeric epoch timestamp from injected epochNow (Date.now in plugin). Monotonic clock independently measures registry age/TTL; compare wall/monotonic drift conservatively (default 100ms; invalid, backwards or excessive jump clears/disables this instance). The helper returns exactly the saved requestStartedAt or null; not a computed timestamp, interval, native inference speed, RTT, TTFT or completed request. Invalid state never invents a sample. The existing observer still records actual observedAt at publication; wall-clock differences after headers are not reliable elapsed durations.
- Preserve existing response.ok, exact response.url, and SSE content-type gates. The existing response body existence check and stream forwarding stay in the caller; this helper never accesses request or response bodies, reads request headers, enumerates response headers, or clones streams.

## Version-pinned source and limits

[OpenCode v2.7.0 native hook types](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/plugin/src/promise/session.ts#L85-L100) expose Request in both hooks, no separate request ID. [Core HTTP wrapper](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/core/src/session/model-request.ts#L676-L704) passes final before.request to response hook; [registry](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/core/src/plugin/hooks.ts#L84-L97), [host](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/core/src/plugin/host.ts#L643-L645), and [Promise adapter](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/plugin/src/promise/adapter.ts#L710-L714) invoke callbacks with the actual objects without serializing them. Later replacement causes an identity miss. Actual installed binary/custom bridge must be verified. [Retry type](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/plugin/src/promise/session.ts#L137-L145) has attempt but no Request, so invalidate only. [Official hook docs](https://opencode.ai/docs/build/plugins/server/#native-http) distinguish native HTTP from WebSocket traffic and describe one-shot bodies.

Important: the pinned wrapper also constructs a fresh Response at lines 699–702, which normally has empty Response.url. Short-circuit responses can also have empty URL. To preserve the existing plugin's exact URL gate and avoid weakening provenance, this adapter **omits** such observations. A synthetic fixture with an explicit response URL is not proof the installed native path exposes it. If the actual runtime does not expose exact Response.url, the plugin may record no metrics; diagnose separately rather than relaxing the URL check or guessing. Request identity is not backend/transport attestation, and a later synthetic short-circuit cannot always be recognized by the observing plugin. The existing native observer's validated terminal SSE metrics are the only source of native counts/timings. This helper does not read or fabricate them.

## Minimal integration directions (not applied)

Use the source helper as a dependency-free local module following the optional plugin's existing build/module conventions. Retain its configuration validation, RPC schema, registration, numeric-only optional output and native observeLocalGenerationMetrics implementation verbatim. Replace only the association path and cleanup:

```js
const association = createRequestAssociation({
  providerID, modelID, endpoint: allowed.href,
  epochNow: () => Date.now(), monotonicNow: () => performance.now(),
  maxPending: 128,
});
const requestHook = await ctx.session.hook("http.request",
  (event) => { association.start(event); }, { providerID });
const retryHook = await ctx.session.hook("retry", (event) => {
  // Retry has session ID, not a Request; invalidate without pairing.
  try { association.invalidateSession(event.sessionID); } catch {}
}, { providerID });
const hook = await ctx.session.hook("http.response", (event) => {
  // Keep finish ahead of early exits so the entry is consumed once.
  const requestStartedAt = association.finish(event);
  if (requestStartedAt === null) return;
  let original, source, sessionID;
  try {
    original = event.response;
    source = original.body;
    sessionID = event.sessionID;
    if (!source) return;
  } catch { return; }
  // Existing observeLocalGenerationMetrics call and callback:
  const body = observeLocalGenerationMetrics(source, (metrics) => {
    const payload = {
      sessionID,
      model: providerID + "/" + modelID,
      metrics: { ...metrics, requestStartedAt, observedAt: Date.now() },
    };
    void registration.events.emit("updated", payload).catch(() => {});
    // Keep existing opt-in numeric-only runtimeOutput behavior unchanged.
  });
  event.response = new Response(body, {
    status: original.status, statusText: original.statusText, headers: original.headers,
  });
}, { providerID });
return async () => {
  association.clear();
  await requestHook.dispose();
  await retryHook.dispose();
  await hook.dispose();
  await registration.dispose();
};
```

Keep this synchronous hook flow before handing body to the already-existing observer; do not tee/clone/read/parse response elsewhere. Protect malformed data before handing a stream to the observer; validate actual cancellation/backpressure and output byte identity on the installed version as separate integration gates. When a trusted cancellation notification with an exact Request is available, call cancel(request); otherwise invalidateSession(sessionID), never pair using the session. No global hooks beyond purpose of this optional plugin; if retry registration unsupported, keep exact-identity association and fail closed/disable optional telemetry based on version checks, not fallback to the buggy map. An event with invalid scope or error consumes/drops its exact pending record.

RPC updated schema remains exactly `{sessionID:string, model:string, metrics:{decodeTokensPerSecond:number, decodeMs:number, prefillTokensPerSecond:number|null, prefillMs:number|null, cachedTokens:number|null, promptTokens:number|null, apiOutputTokens:number|null, requestStartedAt:integer>=0, observedAt:integer>=0}}` with no additional properties. The previously validated native observer remains unchanged; the unit test uses a fictional observer payload to confirm all keys/values pass through and actual captured timestamp is not derived. No real provider response, installed plugin or native SSE output was tested in this isolated helper.
