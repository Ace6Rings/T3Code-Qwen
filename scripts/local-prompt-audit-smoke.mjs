import * as NodeTest from "node:test";
import * as NodeAssert from "node:assert/strict";
import { auditLocalRequestShape, createPromptAuditObserver } from "./local-prompt-audit-core.mjs";
const data = {
  model: "not-logged",
  messages: [
    { role: "system", content: "秘密" },
    { role: "user", content: "SECRET_JJ" },
    { role: "assistant", tool_calls: [{ function: { name: "PRIVATE_TOOL" } }] },
    { role: "tool", content: "xyz" },
    { role: "UNTRUSTED_ROLE", content: "other" },
  ],
  tools: [{ type: "function", function: { name: "PRIVATE_TOOL", description: "secret" } }],
  api_key: "KEY",
};
const body = JSON.stringify(data);
const request = (text = body, headers = {}) =>
  new Request("http://127.0.0.1:3456/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: text,
  });
NodeTest.test(
  "fixed numeric shape, byte-exact original body untouched and no sensitive labels",
  async () => {
    const original = request();
    const r = await auditLocalRequestShape(original);
    NodeAssert.equal(r.requestBytes, Buffer.byteLength(body));
    NodeAssert.equal(r.messageCount, 5);
    NodeAssert.equal(r.roles.other.count, 1);
    NodeAssert.equal(
      r.roles.system.serializedBytes,
      Buffer.byteLength(JSON.stringify(data.messages[0])),
    );
    NodeAssert.equal(r.toolSchemaCount, 1);
    NodeAssert.equal(r.toolSchemaSerializedBytes, Buffer.byteLength(JSON.stringify(data.tools)));
    const logged = JSON.stringify(r);
    for (const forbidden of [
      "SECRET_JJ",
      "秘密",
      "PRIVATE_TOOL",
      "UNTRUSTED_ROLE",
      "KEY",
      "not-logged",
    ])
      NodeAssert.ok(!logged.includes(forbidden));
    NodeAssert.equal(await original.text(), body);
  },
);
NodeTest.test(
  "reject malformed, non-JSON, mismatched length, excess body and missing arrays",
  async () => {
    for (const r of [
      request("{bad"),
      request("{}"),
      request(body, { "content-type": "text/plain" }),
      request(body, { "content-length": "1" }),
      request(body, { "content-length": "99999999" }),
      request("x".repeat(2 * 1024 * 1024 + 1)),
    ])
      NodeAssert.equal(await auditLocalRequestShape(r), null);
  },
);

const requestValue = (value) => request(JSON.stringify(value));
NodeTest.test(
  "same-session structural prefix and schema-change metric, no digest or raw content",
  async () => {
    const obs = createPromptAuditObserver();
    const first = await obs.observe("s1", requestValue(data));
    NodeAssert.equal(first.prefix, undefined);
    const next = {
      ...data,
      messages: [...data.messages, { role: "user", content: "NEW_PRIVATE" }],
    };
    const original = requestValue(next);
    const second = await obs.observe("s1", original);
    NodeAssert.deepEqual(second.prefix, {
      previousMessageCount: 5,
      sharedMessages: 5,
      sharedMessageSerializedBytes: Object.values(first.roles).reduce(
        (n, r) => n + r.serializedBytes,
        0,
      ),
      toolSchemasUnchanged: 1,
    });
    NodeAssert.equal(await original.text(), JSON.stringify(next));
    const changed = {
      ...next,
      messages: [{ ...next.messages[0], content: "changed" }, ...next.messages.slice(1)],
      tools: [],
    };
    const third = await obs.observe("s1", requestValue(changed));
    NodeAssert.equal(third.prefix.sharedMessages, 0);
    NodeAssert.equal(third.prefix.toolSchemasUnchanged, 0);
    const wire = JSON.stringify(second);
    for (const forbidden of ["NEW_PRIVATE", "PRIVATE_TOOL", "SECRET_JJ", "digest", "s1"])
      NodeAssert.ok(!wire.includes(forbidden));
    NodeAssert.equal((await obs.observe("s2", requestValue(next))).prefix, undefined);
    obs.clear();
    NodeAssert.equal(await obs.observe("s1", requestValue(next)), null);
  },
);
NodeTest.test(
  "malformed and excessive history observations invalidate prefix rather than compare across gaps",
  async () => {
    const obs = createPromptAuditObserver();
    await obs.observe("s", requestValue(data));
    NodeAssert.equal(await obs.observe("s", request("{bad")), null);
    NodeAssert.equal((await obs.observe("s", requestValue(data))).prefix, undefined);
    const many = { messages: Array.from({ length: 257 }, () => ({ role: "user", content: "x" })) };
    NodeAssert.equal((await obs.observe("s", requestValue(many))).prefix, undefined);
    NodeAssert.equal((await obs.observe("s", requestValue(data))).prefix, undefined);
    obs.clear();
  },
);
function delayedRequest() {
  let resume;
  const stream = new ReadableStream({
    start(controller) {
      resume = () => {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      };
    },
  });
  return {
    original: new Request("http://127.0.0.1:3456/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    }),
    resume,
  };
}
NodeTest.test(
  "stalled clone observation ends without waiting for original stream; original remains intact",
  async () => {
    const { original, resume } = delayedRequest();
    try {
      const result = await Promise.race([
        auditLocalRequestShape(original),
        new Promise((_, reject) => {
          const t = setTimeout(() => reject(new Error("audit did not release")), 1000);
          t.unref();
        }),
      ]);
      NodeAssert.equal(result, null);
    } finally {
      resume();
    }
    NodeAssert.equal(await original.text(), body);
  },
);
NodeTest.test(
  "busy observer skips rather than queues and does not compare across missed same-session request",
  async () => {
    const obs = createPromptAuditObserver();
    let a = delayedRequest(),
      b = delayedRequest();
    try {
      await obs.observe("s", requestValue(data));
      const active = obs.observe("s", a.original);
      const other = obs.observe("t", b.original);
      const skipped = requestValue(data);
      NodeAssert.equal(await obs.observe("u", skipped), null);
      NodeAssert.equal(await skipped.text(), body);
      NodeAssert.equal(await obs.observe("s", requestValue(data)), null);
      a.resume();
      b.resume();
      NodeAssert.equal(await active, null);
      NodeAssert.ok(await other);
      NodeAssert.equal((await obs.observe("s", requestValue(data))).prefix, undefined);
    } finally {
      obs.clear();
    }
  },
);
NodeTest.test("bounded session history eviction yields no cross-session comparison", async () => {
  const obs = createPromptAuditObserver();
  await obs.observe("old", requestValue(data));
  for (let i = 0; i < 64; i++) await obs.observe(`fresh-${i}`, requestValue(data));
  NodeAssert.equal((await obs.observe("old", requestValue(data))).prefix, undefined);
  obs.clear();
});
