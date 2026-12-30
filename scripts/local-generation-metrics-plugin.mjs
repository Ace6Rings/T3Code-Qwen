// Install only in a dedicated, trusted OpenCode project and configure exact provider/model/endpoint.
// This file requires OpenCode 2.7's own plugin host, not the T3 package dependencies.
import { Plugin } from "@opencode/plugin";
import { Rpc } from "@opencode/plugin/rpc";
import { observeLocalGenerationMetrics } from "../packages/provider-opencode/src/server/v2/localGenerationMetrics.ts";
const number = { type: "number", minimum: 0 };
const optionalNumber = { type: ["number", "null"], minimum: 0 };
const metricKeys = ["decodeTokensPerSecond", "decodeMs", "prefillTokensPerSecond", "prefillMs", "cachedTokens", "promptTokens", "apiOutputTokens", "requestStartedAt", "observedAt"];
const Metrics = Rpc.define({
  id: "t3.generation-metrics",
  methods: {},
  events: { updated: { schema: {
    type: "object", additionalProperties: false,
    properties: { sessionID: { type: "string" }, model: { type: "string" }, metrics: {
      type: "object", additionalProperties: false, required: metricKeys,
      properties: {
        decodeTokensPerSecond: number, decodeMs: number, prefillTokensPerSecond: optionalNumber,
        prefillMs: optionalNumber, cachedTokens: optionalNumber, promptTokens: optionalNumber,
        apiOutputTokens: optionalNumber, requestStartedAt: { type: "integer", minimum: 0 }, observedAt: { type: "integer", minimum: 0 },
      },
    } }, required: ["sessionID", "model", "metrics"],
  } } },
});
export default Plugin.define({
  id: "t3-local-generation-metrics",
  async setup(ctx) {
    const { providerID, modelID, endpoint } = ctx.options;
    if (typeof providerID !== "string" || typeof modelID !== "string" || typeof endpoint !== "string") return;
    let allowed;
    try { allowed = new URL(endpoint); } catch { return; }
    if (allowed.protocol !== "http:" || allowed.hostname !== "127.0.0.1" || allowed.username || allowed.password || allowed.search || allowed.hash || !allowed.port || allowed.pathname !== "/v1/chat/completions") return;
    const registration = await ctx.rpc.register(Metrics, {});
    const pending = new Map();
    const requestHook = await ctx.session.hook("http.request", (event) => {
      if (event.kind !== "primary" || event.model.providerID !== providerID || event.model.id !== modelID || event.request.url !== allowed.href || event.request.method !== "POST") return;
      // If an overlapping request or response-less retry makes a match ambiguous, omit metrics.
      const earlier = pending.get(event.sessionID);
      pending.set(event.sessionID, earlier === undefined ? Date.now() : null);
      if (pending.size > 128) pending.delete(pending.keys().next().value);
    }, { providerID });
    const hook = await ctx.session.hook("http.response", (event) => {
      if (event.kind !== "primary" || event.model.providerID !== providerID || event.model.id !== modelID || event.response.url !== allowed.href || !event.response.ok || !event.response.body || !event.response.headers.get("content-type")?.startsWith("text/event-stream")) return;
      const requestStartedAt = pending.get(event.sessionID);
      pending.delete(event.sessionID);
      if (typeof requestStartedAt !== "number") return;
      const original = event.response;
      const body = observeLocalGenerationMetrics(original.body, (metrics) => {
        const payload = { sessionID: event.sessionID, model: providerID + "/" + modelID, metrics: { ...metrics, requestStartedAt, observedAt: Date.now() } };
        void registration.events.emit("updated", payload).catch(() => {});
        // Numeric runtime feedback only; no session, prompts, tools, or credentials.
        if (ctx.options.runtimeOutput === true) console.info(`[local metrics] decode ${metrics.decodeTokensPerSecond.toFixed(1)} tok/s; prefill ${metrics.prefillTokensPerSecond ?? "N/A"} tok/s`);
      });
      event.response = new Response(body, { status: original.status, statusText: original.statusText, headers: original.headers });
    }, { providerID });
    return async () => { pending.clear(); await requestHook.dispose(); await hook.dispose(); await registration.dispose(); };
  },
});
