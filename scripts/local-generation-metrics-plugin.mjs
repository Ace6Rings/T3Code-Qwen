// Install only in a dedicated, trusted OpenCode project and configure exact provider/model/endpoint.
// This file requires OpenCode 2.7's own plugin host, not the T3 package dependencies.
import { Plugin } from "@opencode/plugin";
import { Rpc } from "@opencode/plugin/rpc";
import { observeLocalGenerationMetrics } from "../packages/provider-opencode/src/server/v2/localGenerationMetrics.ts";
import { createRequestAssociation } from "./local-generation-association.mjs";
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
    if (endpoint.length > 2048) return;
    let allowed;
    try { allowed = new URL(endpoint); } catch { return; }
    if (allowed.protocol !== "http:" || allowed.hostname !== "127.0.0.1" || allowed.username || allowed.password || allowed.search || allowed.hash || !allowed.port || allowed.pathname !== "/v1/chat/completions") return;
    let association;
    try { association = createRequestAssociation({ providerID, modelID, endpoint: allowed.href }); } catch { return; }
    let active = false;
    const disposables = [];
    const publications = new Set();
    let cleanupPromise;
    // Fail closed before disposal starts. Attempt ALL acquired disposals, even on errors.
    const cleanup = () => {
      active = false;
      association.clear();
      publications.clear();
      if (!cleanupPromise) cleanupPromise = Promise.resolve().then(async () => {
        const failures = [];
        for (const resource of disposables.splice(0).reverse()) {
          try { await resource.dispose(); } catch (error) { failures.push(error); }
        }
        return failures;
      });
      return cleanupPromise;
    };
    try {
      const registration = await ctx.rpc.register(Metrics, {});
      disposables.push(registration);
      const requestHook = await ctx.session.hook("http.request", (event) => {
        if (active) association.start(event);
      }, { providerID });
      disposables.push(requestHook);
      const retryHook = await ctx.session.hook("retry", (event) => {
        if (!active) return;
        try {
          const { sessionID, model } = event;
          if (model.providerID !== providerID || model.id !== modelID ||
              !association.invalidateSession(sessionID)) return;
          // Retry has no Request identity; invalidate, never pair by session.
          // Also suppress any earlier wrapped stream's late publication.
          for (const ticket of publications) {
            if (ticket.sessionID === sessionID) publications.delete(ticket);
          }
        } catch {}
      }, { providerID });
      disposables.push(retryHook);
      const hook = await ctx.session.hook("http.response", (event) => {
        if (!active) return;
        const requestStartedAt = association.finish(event);
        if (requestStartedAt === null) return;
        let original, source, sessionID, signal, status, statusText, headers;
        try {
          original = event.response;
          source = original.body;
          sessionID = event.sessionID;
          signal = event.request.signal;
          status = original.status;
          statusText = original.statusText;
          headers = original.headers;
          if (!source || signal.aborted) return;
        } catch { return; }
        // No response body is retained here. Bounded one-use publication tickets
        // avoid late callbacks after retry, cancel, disposal or duplicate emit.
        if (publications.size >= 128) publications.delete(publications.values().next().value);
        const ticket = { sessionID };
        publications.add(ticket);
        let wrapped = false;
        try {
          const body = observeLocalGenerationMetrics(source, (metrics) => {
            if (!publications.delete(ticket) || !active || !wrapped || signal.aborted) return;
            const payload = { sessionID, model: providerID + "/" + modelID, metrics: { ...metrics, requestStartedAt, observedAt: Date.now() } };
            // Both synchronous and asynchronous optional telemetry errors are contained.
            try { void registration.events.emit("updated", payload).catch(() => {}); } catch {}
            // Numeric runtime feedback only; no session, prompts, tools, or credentials.
            try {
              if (ctx.options.runtimeOutput === true) console.info(`[local metrics] decode ${metrics.decodeTokensPerSecond.toFixed(1)} tok/s; prefill ${metrics.prefillTokensPerSecond ?? "N/A"} tok/s`);
            } catch {}
          });
          event.response = new Response(body, { status, statusText, headers });
          wrapped = true;
        } catch {
          publications.delete(ticket);
          // No speculative reads or replacement on failure; the trusted observer
          // owns its stream contract and cannot be rolled back after locking.
        }
      }, { providerID });
      disposables.push(hook);
      active = true;
    } catch (setupError) {
      await cleanup();
      throw setupError;
    }
    return async () => {
      const failures = await cleanup();
      if (failures.length) throw new AggregateError(failures, "Local metrics cleanup failed");
    };
  },
});
