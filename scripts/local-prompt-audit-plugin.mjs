// Optional OpenCode 2.7 measurement-only plugin. Install only in an explicitly authorized isolated profile.
import { Plugin } from "@opencode/plugin";
import { createPromptAuditObserver } from "./local-prompt-audit-core.mjs";
export default Plugin.define({
  id: "t3-local-prompt-audit",
  async setup(ctx) {
    const { providerID, modelID, endpoint } = ctx.options;
    if (
      ctx.options.enabled !== true ||
      typeof providerID !== "string" ||
      typeof modelID !== "string" ||
      typeof endpoint !== "string"
    )
      return;
    let url;
    try {
      url = new URL(endpoint);
    } catch {
      return;
    }
    if (
      url.protocol !== "http:" ||
      url.hostname !== "127.0.0.1" ||
      !url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/v1/chat/completions"
    )
      return;
    const observer = createPromptAuditObserver();
    const sessions = new Map();
    let nextSession = 0,
      nextRequest = 0;
    let active = true;
    const hook = await ctx.session.hook(
      "http.request",
      async (event) => {
        if (
          !active ||
          event.kind !== "primary" ||
          event.model.providerID !== providerID ||
          event.model.id !== modelID ||
          event.request.url !== url.href ||
          event.request.method !== "POST"
        )
          return;
        try {
          let session = sessions.get(event.sessionID);
          if (session === undefined) {
            session = ++nextSession;
            sessions.set(event.sessionID, session);
            if (sessions.size > 128) sessions.delete(sessions.keys().next().value);
          }
          const request = ++nextRequest;
          const audit = await observer.observe(event.sessionID, event.request);
          if (!active) return;
          if (audit)
            console.info("[local prompt audit] " + JSON.stringify({ session, request, ...audit }));
          else
            console.info(
              "[local prompt audit] " + JSON.stringify({ session, request, unavailable: 1 }),
            );
        } catch {
          /* optional measurement may not block actual request */
        }
      },
      { providerID },
    );
    return async () => {
      active = false;
      observer.clear();
      sessions.clear();
      await hook.dispose();
    };
  },
});
