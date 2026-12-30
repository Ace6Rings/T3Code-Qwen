import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLocalGenerationMetrics as parse, observeLocalGenerationMetrics as observe } from "../packages/provider-opencode/src/server/v2/localGenerationMetrics.ts";
const frame = { id: "chatcmpl-test", choices: [{ delta: {}, finish_reason: "stop" }], timings: { predicted_n: 85, predicted_ms: 2000, predicted_per_second: 40, prompt_per_second: 300, prompt_ms: 400, prompt_n: 120, cache_n: 380 } };
test("native rate is authoritative; API output count can differ", () => {
  assert.deepEqual(parse(frame), { decodeTokensPerSecond: 40, decodeMs: 2000, prefillTokensPerSecond: 300, prefillMs: 400, promptTokens: 120, cachedTokens: 380, apiOutputTokens: 85 });
});
test("missing, incomplete, malformed or one-token metrics unavailable", () => {
  for (const timing of [undefined, { predicted_n: 1, predicted_ms: 1, predicted_per_second: 1000 }, { predicted_n: 3, predicted_ms: 0, predicted_per_second: 400 }, { predicted_n: 80, predicted_ms: 2000, predicted_per_second: NaN }]) assert.equal(parse({ ...frame, timings: timing }), null);
  assert.equal(parse({ ...frame, choices: [{ finish_reason: null }] }), null);
});
test("fragmented UTF-8 SSE pass-through, only final numeric sample, deduplicated", async () => {
  const raw = new TextEncoder().encode(': ping\r\n\r\ndata: {"choices":[{"delta":{"content":"🐱"}}]}\r\n\r\n' + "data: " + JSON.stringify(frame) + "\r\n\r\n" + "data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n\n");
  const input = new ReadableStream({ start(controller) { for (let i = 0; i < raw.length; i += 3) controller.enqueue(raw.slice(i, i + 3)); controller.close(); } });
  const results = [];
  const result = new Uint8Array(await new Response(observe(input, (sample) => results.push(sample))).arrayBuffer());
  assert.deepEqual(result, raw);
  assert.deepEqual(results, [parse(frame)]);
});
test("oversized response line fails open, observer exception cannot break stream", async () => {
  const raw = 'data: ' + 'a'.repeat(70000) + '\n\ndata: ' + JSON.stringify(frame) + '\n\n';
  let invoked = 0;
  const output = await new Response(observe(new Response(raw).body, () => { invoked++; throw Error("observer"); })).text();
  assert.equal(output, raw);
  assert.equal(invoked, 1);
});
