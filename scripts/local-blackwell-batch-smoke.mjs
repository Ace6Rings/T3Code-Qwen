import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeHttp from "node:http";
import { readLocalJson, requestLocal } from "./local-blackwell-http.mjs";
import { buildProfile } from "./local-blackwell-profile.mjs";
import {
  compileSchema,
  validateBatch,
  nativeFrames,
  runWave,
  summarizeWave,
  lockBatch,
} from "./local-blackwell-batch.mjs";

const profile = buildProfile({ engine: "llama", model: "qwen-fixture", slots: 2 });
const schema = {
  type: "object",
  properties: {
    label: { type: "string", enum: ["red", "blue"] },
    values: {
      type: "array",
      minItems: 1,
      maxItems: 2,
      items: { type: "integer", minimum: -2, maximum: 10 },
    },
  },
  required: ["label", "values"],
  additionalProperties: false,
};
const correct = { label: "red", values: [1] };
const tasks = (count = 1) => ({
  schema,
  tasks: Array.from({ length: count }, (_, i) => ({
    id: "case_" + i,
    prompt: "Synthetic label and values",
    maxOutputTokens: 64,
    expected: correct,
  })),
});
const encode = (x) => new TextEncoder().encode(x);
const frame = (content, slot = 0, extra = {}) => ({
  index: 0,
  id_slot: slot,
  content,
  stop: false,
  tokens_predicted: 1,
  tokens_evaluated: 3,
  ...extra,
});
const final = (slot = 0, extra = {}) => ({
  ...frame("", slot),
  stop: true,
  model: profile.model,
  tokens_evaluated: 3,
  tokens_predicted: 8,
  truncated: false,
  stop_type: "eos",
  timings: { predicted_per_second: 30, predicted_ms: 267 },
  ...extra,
});
const sse = (...frames) =>
  frames.map((f) => `data: ${typeof f === "string" ? f : JSON.stringify(f)}\n\n`).join("");
function response(text, chunkSize = 7) {
  const bytes = encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += chunkSize)
          controller.enqueue(bytes.slice(i, i + chunkSize));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
  );
}
function harness({ tokens = [90, 123, 456], busy = false, onStream, propsOverride = {} } = {}) {
  let generationCount = 0;
  let snapshotCount = 0;
  let templateCount = 0;
  let tokenizeCount = 0;
  const requestBodies = [];
  return {
    counts: () => ({ generationCount, snapshotCount }),
    preflightCounts: () => ({ templateCount, tokenizeCount }),
    requestBodies,
    json: async (route, payload) => {
      switch (route) {
        case "/health":
          return { status: "ok" };
        case "/props":
          return {
            model_alias: profile.model,
            total_slots: 2,
            default_generation_settings: { n_ctx: 4096 },
            ...propsOverride,
          };
        case "/v1/models":
          return { data: [{ id: profile.model }] };
        case "/slots":
          snapshotCount++;
          return [0, 1].map((id) => ({ id, n_ctx: 4096, is_processing: busy && id === 0 }));
        case "/apply-template":
          templateCount++;
          NodeAssert.equal(payload.chat_template_kwargs.enable_thinking, false);
          NodeAssert.equal(payload.prompt_hints, false);
          NodeAssert.ok(payload.messages.every((m) => typeof m.content === "string"));
          NodeAssert.ok(!JSON.stringify(payload).includes('"expected"'));
          return { prompt: "rendered synthetic prompt" };
        case "/tokenize":
          tokenizeCount++;
          NodeAssert.equal(payload.content, "rendered synthetic prompt");
          NodeAssert.equal(payload.add_special, true);
          NodeAssert.equal(payload.parse_special, true);
          return { tokens };
        default:
          throw new Error("unexpected endpoint");
      }
    },
    stream: async (body) => {
      requestBodies.push(body);
      const slot = generationCount++;
      if (onStream) return onStream(body, slot);
      return response(
        sse(frame('{"label":"red",', slot), frame('"values":[1]}', slot), final(slot), "[DONE]"),
      );
    },
  };
}

NodeTest.test(
  "bounded strict recursive schema and fixture admission reject unsupported/wrong constraints",
  () => {
    const valid = compileSchema(schema);
    NodeAssert.equal(valid(correct), true);
    NodeAssert.equal(valid({ label: "red", values: [1], extra: false }), false);
    NodeAssert.equal(valid({ label: "BLUE", values: [1] }), false);
    NodeAssert.equal(valid({ label: "red", values: [1, 2, 3] }), false);
    NodeAssert.equal(valid({ label: "red", values: [NaN] }), false);
    NodeAssert.throws(
      () => compileSchema({ ...schema, $ref: "https://example.org" }),
      /Object schemas/,
    );
    NodeAssert.throws(() => compileSchema({ ...schema, required: ["label"] }), /field set/);
    NodeAssert.throws(() => validateBatch(tasks(3), profile), /wave/);
    const invalid = tasks();
    invalid.tasks[0].expected = { label: "red", values: [20] };
    NodeAssert.throws(() => validateBatch(invalid, profile), /fixture/);
  },
);

NodeTest.test(
  "prepare-only counts rendered native IDs; never dispatches inference; oversized exact input blocks whole wave",
  async () => {
    const transport = harness();
    const prep = await runWave({ batch: tasks(2), profile, ...transport });
    NodeAssert.equal(prep.status, "prepared_only");
    NodeAssert.deepEqual(
      prep.plan.map((p) => p.inputTokens),
      [3, 3],
    );
    NodeAssert.equal(transport.counts().generationCount, 0);
    const tooLarge = harness({ tokens: Array(3201).fill(7) });
    await NodeAssert.rejects(
      runWave({ batch: tasks(2), profile, run: true, ...tooLarge }),
      /Exact rendered input/,
    );
    NodeAssert.equal(tooLarge.counts().generationCount, 0);
    const busy = harness({ busy: true });
    await NodeAssert.rejects(
      runWave({ batch: tasks(2), profile, run: true, ...busy }),
      /server is busy/,
    );
    NodeAssert.equal(busy.counts().generationCount, 0);
    const wrong = harness({ propsOverride: { model_alias: "other" } });
    await NodeAssert.rejects(
      runWave({ batch: tasks(2), profile, run: true, ...wrong }),
      /Wrong or unready/,
    );
  },
);

NodeTest.test(
  "exact prompt preparation shared only within the wave; each cap and generation stays independent",
  async () => {
    const transport = harness();
    const batch = tasks(2);
    batch.tasks[0].maxInputTokens = 3;
    batch.tasks[0].maxOutputTokens = 32;
    batch.tasks[1].maxInputTokens = 4;
    batch.tasks[1].maxOutputTokens = 128;
    const reply = await runWave({ batch, profile, run: true, ...transport });
    NodeAssert.deepEqual(reply.summary.preflight, { uniquePrompts: 1, reusedPreparations: 1 });
    NodeAssert.deepEqual(transport.preflightCounts(), { templateCount: 1, tokenizeCount: 1 });
    NodeAssert.deepEqual(
      transport.requestBodies.map((b) => b.n_predict),
      [32, 128],
    );
    NodeAssert.notEqual(transport.requestBodies[0].prompt, transport.requestBodies[1].prompt);
    NodeAssert.deepEqual(
      reply.plan.map((p) => [p.id, p.inputCap, p.outputCap]),
      [
        ["case_0", 3, 32],
        ["case_1", 4, 128],
      ],
    );
    NodeAssert.deepEqual(
      reply.results.map((r) => r.status),
      ["expected_exact", "expected_exact"],
    );
    // Another independent wave must render/tokenize again, even with identical bytes.
    await runWave({ batch, profile, ...transport });
    NodeAssert.deepEqual(transport.preflightCounts(), { templateCount: 2, tokenizeCount: 2 });
    // Unicode visually equivalent strings are not byte-identical and aren't coalesced.
    batch.tasks[0].prompt = "café";
    batch.tasks[1].prompt = "cafe\u0301";
    const different = await runWave({ batch, profile, ...transport });
    NodeAssert.deepEqual(different.preflight, { uniquePrompts: 2, reusedPreparations: 0 });
    NodeAssert.deepEqual(transport.preflightCounts(), { templateCount: 4, tokenizeCount: 4 });
  },
);

NodeTest.test(
  "per-task explicit input budget preserves default and exact context/output reserve",
  async () => {
    const smallOutput = tasks(2);
    smallOutput.tasks[0].maxInputTokens = 3904; // 4096 - 64 - 128
    smallOutput.tasks[1].maxInputTokens = 3904;
    const exact = harness({ tokens: Array(3904).fill(7) });
    const result = await runWave({ batch: smallOutput, profile, ...exact });
    NodeAssert.deepEqual(
      result.plan.map((p) => p.inputTokens),
      [3904, 3904],
    );
    NodeAssert.deepEqual(exact.preflightCounts(), { templateCount: 1, tokenizeCount: 1 });
    const defaultSibling = structuredClone(smallOutput);
    delete defaultSibling.tasks[1].maxInputTokens;
    const refused = harness({ tokens: Array(3904).fill(7) });
    await NodeAssert.rejects(
      runWave({ batch: defaultSibling, profile, run: true, ...refused }),
      /Exact rendered input/,
    );
    NodeAssert.equal(refused.counts().generationCount, 0);
    NodeAssert.deepEqual(refused.preflightCounts(), { templateCount: 1, tokenizeCount: 1 });
    const tooLarge = structuredClone(smallOutput);
    tooLarge.tasks[1].maxInputTokens = 3905;
    const preRejected = harness();
    await NodeAssert.rejects(
      runWave({ batch: tooLarge, profile, run: true, ...preRejected }),
      /explicit task input cap/,
    );
    NodeAssert.deepEqual(preRejected.counts(), { generationCount: 0, snapshotCount: 0 });
    const incompatible = structuredClone(smallOutput);
    incompatible.tasks[1].maxOutputTokens = 768;
    NodeAssert.throws(() => validateBatch(incompatible, profile), /explicit task input cap/);
    const tighter = tasks(2);
    tighter.tasks[1].maxInputTokens = 2;
    const sibling = harness();
    await NodeAssert.rejects(
      runWave({ batch: tighter, profile, run: true, ...sibling }),
      /Exact rendered input/,
    );
    NodeAssert.equal(sibling.counts().generationCount, 0);
    NodeAssert.deepEqual(sibling.preflightCounts(), { templateCount: 1, tokenizeCount: 1 });
  },
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
const profile8 = buildProfile({ engine: "llama", model: "qwen-fixture", slots: 8 });
const uniqueTasks = () => ({
  ...tasks(8),
  tasks: tasks(8).tasks.map((task, i) => ({ ...task, prompt: `unique-${i}` })),
});
function metadata8(route) {
  if (route === "/health") return { status: "ok" };
  if (route === "/props")
    return {
      model_alias: profile8.model,
      total_slots: 8,
      default_generation_settings: { n_ctx: 4096 },
    };
  if (route === "/v1/models") return { data: [{ id: profile8.model }] };
  if (route === "/slots")
    return Array.from({ length: 8 }, (_, id) => ({ id, n_ctx: 4096, is_processing: false }));
  throw new Error("unexpected metadata route");
}

NodeTest.test(
  "work-conserving preflight starts next unique task while slow earlier task is pending, keeps four HTTP chains and stable plan order",
  { timeout: 3000 },
  async (t) => {
    const slow = deferred();
    const fifth = deferred();
    let active = 0;
    let peak = 0;
    let calls = 0;
    let generation = 0;
    const started = [];
    const finished = [];
    const begin = performance.now();
    const json = async (route, body) => {
      if (route === "/apply-template") {
        const prompt = body.messages[1].content;
        ++calls;
        active++;
        peak = Math.max(peak, active);
        started.push(prompt);
        if (prompt === "unique-4") fifth.resolve();
        if (prompt === "unique-0") await slow.promise;
        return { prompt };
      }
      if (route === "/tokenize") {
        ++calls;
        active--;
        finished.push(body.content);
        return { tokens: [90, 123, 456] };
      }
      return metadata8(route);
    };
    const operation = runWave({
      batch: uniqueTasks(),
      profile: profile8,
      json,
      stream: () => {
        generation++;
        throw new Error("unexpected generation");
      },
    });
    await fifth.promise; // deterministic frontier: task 4 started before slow task 0 resolves
    NodeAssert.equal(finished.includes("unique-0"), false);
    const fifthMs = performance.now() - begin;
    slow.resolve();
    const result = await operation;
    NodeAssert.deepEqual(
      result.plan.map((p) => p.id),
      uniqueTasks().tasks.map((p) => p.id),
    );
    NodeAssert.equal(peak, 4);
    NodeAssert.equal(active, 0);
    NodeAssert.equal(calls, 16);
    NodeAssert.equal(generation, 0);
    NodeAssert.deepEqual(result.preflight, { uniquePrompts: 8, reusedPreparations: 0 });
    t.diagnostic(
      `synthetic controlled mock: task5 admitted before blocked task1; peak=${peak}, preflight calls=${calls}, task5 frontier=${fifthMs.toFixed(3)}ms, wall=${result.prepareWallMs}ms`,
    );
  },
);

NodeTest.test(
  "synthetic staggered metadata latency comparison, exact call counts",
  { timeout: 3000 },
  async (t) => {
    const batch = uniqueTasks();
    const delay = async (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    function timedMock() {
      let calls = 0;
      const json = async (route, body) => {
        if (route === "/apply-template") {
          calls++;
          const prompt = body.messages[1].content;
          await delay(["unique-0", "unique-4"].includes(prompt) ? 80 : 5);
          return { prompt };
        }
        if (route === "/tokenize") {
          calls++;
          await delay(5);
          return { tokens: [90, 123, 456] };
        }
        return metadata8(route);
      };
      return { json, calls: () => calls };
    }
    const old = timedMock();
    const begin = performance.now();
    // Reference previous group-of-four barrier, same exact eight two-call fixtures.
    for (let offset = 0; offset < batch.tasks.length; offset += 4) {
      await Promise.all(
        batch.tasks.slice(offset, offset + 4).map(async (task) => {
          const rendered = await old.json("/apply-template", {
            messages: [
              { role: "system", content: "test" },
              { role: "user", content: task.prompt },
            ],
          });
          await old.json("/tokenize", { content: rendered.prompt });
        }),
      );
    }
    const oldMs = performance.now() - begin;
    const work = timedMock();
    const result = await runWave({ batch, profile: profile8, json: work.json });
    NodeAssert.equal(old.calls(), 16);
    NodeAssert.equal(work.calls(), 16);
    NodeAssert.equal(result.plan.length, 8);
    t.diagnostic(
      `synthetic stagger only: prior barrier ${oldMs.toFixed(1)}ms / ${old.calls()} calls; work-conserving ${result.prepareWallMs}ms / ${work.calls()} calls. No live model benchmark.`,
    );
  },
);

NodeTest.test(
  "failed preparation stops new admission, waits admitted requests to settle, no inference",
  { timeout: 3000 },
  async () => {
    const failure = deferred();
    const outstanding = deferred();
    const four = deferred();
    let active = 0;
    let starts = 0;
    let settled = false;
    let generation = 0;
    const json = async (route, body) => {
      if (route === "/apply-template") {
        const index = +body.messages[1].content.split("-").at(-1);
        active++;
        if (++starts === 4) four.resolve();
        try {
          if (index === 0) await failure.promise;
          else await outstanding.promise;
          return { prompt: String(index) };
        } finally {
          active--;
        }
      }
      if (route === "/tokenize") return { tokens: [90, 123, 456] };
      return metadata8(route);
    };
    const operation = runWave({
      batch: uniqueTasks(),
      profile: profile8,
      json,
      run: true,
      stream: () => {
        generation++;
        throw new Error("unexpected generation");
      },
    });
    const rejected = operation.then(
      () => {
        settled = true;
        NodeAssert.fail("expected rejection");
      },
      (error) => {
        settled = true;
        NodeAssert.match(error.message, /fixture metadata error/);
      },
    );
    await four.promise;
    failure.reject(new Error("fixture metadata error"));
    await new Promise((resolve) => setImmediate(resolve));
    NodeAssert.equal(active, 3);
    NodeAssert.equal(starts, 4);
    NodeAssert.equal(settled, false);
    outstanding.resolve();
    await rejected;
    NodeAssert.equal(active, 0);
    NodeAssert.equal(starts, 4);
    NodeAssert.equal(generation, 0);
  },
);

NodeTest.test(
  "one-wave native request uses exact pre-counted IDs and one schema, reports all independent output counts",
  async () => {
    const transport = harness();
    const reply = await runWave({ batch: tasks(2), profile, run: true, ...transport });
    NodeAssert.equal(reply.status, "review_candidates_only");
    NodeAssert.deepEqual(
      reply.results.map((r) => r.status),
      ["expected_exact", "expected_exact"],
    );
    NodeAssert.equal(reply.summary.distinctReportedSlots, 2);
    NodeAssert.equal(reply.summary.knownGeneratedTokens, 16);
    NodeAssert.equal(reply.summary.usageCoverage, 2);
    NodeAssert.equal(reply.summary.postWaveVerified, true);
    NodeAssert.equal(reply.summary.expectedExactTasks, 2);
    NodeAssert.equal(reply.results[0].usage.nativeDecodeTokensPerSecond, 30);
    NodeAssert.equal(reply.results[0].candidate.label, "red");
    NodeAssert.deepEqual(transport.counts(), { generationCount: 2, snapshotCount: 3 });
    for (const body of transport.requestBodies) {
      NodeAssert.deepEqual(body.prompt, [90, 123, 456]);
      NodeAssert.equal(body.n_predict, 64);
      NodeAssert.deepEqual(body.json_schema, schema);
      NodeAssert.equal(body.cache_prompt, false);
      NodeAssert.equal(body.stream, true);
      NodeAssert.ok(!body.response_fields.includes("prompt"));
    }
  },
);

NodeTest.test(
  "shape-only, expected mismatch, duplicate JSON, truncation, native count mismatch and missing terminal never imply correctness",
  async () => {
    const noFixture = tasks();
    delete noFixture.tasks[0].expected;
    const shape = await runWave({ batch: noFixture, profile, run: true, ...harness() });
    NodeAssert.equal(shape.results[0].status, "shape_only");
    const cases = [
      [sse(frame('{"label":"blue","values":[1]}'), final()), "expected_mismatch", true],
      [sse(frame('{"label":"red","label":"red","values":[1]}'), final()), "invalid_json", true],
      [sse(frame('{"label":"red","values":[20]}'), final()), "invalid_schema", true],
      [
        sse(frame(JSON.stringify(correct)), final(0, { stop_type: "limit", tokens_predicted: 64 })),
        "rejected_finish",
        true,
      ],
      [
        sse(frame(JSON.stringify(correct)), final(0, { tokens_predicted: 65 })),
        "rejected_finish",
        true,
      ],
      [
        sse(frame(JSON.stringify(correct)), final(0, { tokens_evaluated: 999 })),
        "needs_drain_check",
        false,
      ],
      [sse(frame(JSON.stringify(correct))), "needs_drain_check", false],
      [
        sse(frame(JSON.stringify(correct)), final(0, { model: "foreign" })),
        "needs_drain_check",
        false,
      ],
      [sse(frame(JSON.stringify(correct), 0, { index: 9 }), final()), "needs_drain_check", false],
      [sse(frame(JSON.stringify(correct)), final(), frame("late")), "needs_drain_check", false],
    ];
    for (const [payload, status, known] of cases) {
      const t = harness({ onStream: () => response(payload) });
      const result = await runWave({ batch: tasks(), profile, run: true, ...t });
      NodeAssert.equal(result.results[0].status, status);
      NodeAssert.equal(result.results[0].candidate, undefined);
      NodeAssert.equal(result.results[0].usage !== null, known);
      NodeAssert.equal(t.counts().generationCount, 1);
      if (!known) NodeAssert.equal(result.summary.aggregateNativeGeneratedTokensPerSecond, null);
    }
  },
);

NodeTest.test(
  "native SSE parser splits UTF8/CRLF, supports comments, and fails incomplete event",
  async () => {
    const text = ': ping\r\ndata: {"content":"é😀"}\r\n\r\n';
    const parsed = [];
    for await (const event of nativeFrames(response(text, 1).body)) parsed.push(event);
    NodeAssert.deepEqual(parsed, ['{"content":"é😀"}']);
    await NodeAssert.rejects(async () => {
      for await (const _ of nativeFrames(response('data: {"a":1}\n').body)) {
        /* no delivery */
      }
    }, /Incomplete SSE/);
  },
);

NodeTest.test(
  "batch rates are not sums of per-request decode rates and unknown usage nulls throughput",
  () => {
    const a = {
      slot: 0,
      status: "expected_exact",
      expectedFixture: true,
      shapeValid: true,
      usage: { generatedTokens: 100, nativeDecodeTokensPerSecond: 40 },
    };
    const b = { ...a, slot: 1 };
    const summary = summarizeWave([a, b], 4000, 2000);
    NodeAssert.equal(summary.aggregateNativeGeneratedTokensPerSecond, 100);
    NodeAssert.equal(summary.aggregateEndToEndGeneratedTokensPerSecond, 50);
    NodeAssert.equal(summary.shapeValidTasksPerSecond, 0.5);
    NodeAssert.equal(summary.expectedExactTasksPerSecond, 0.5);
    const uncertain = summarizeWave(
      [a, { ...b, status: "needs_drain_check", usage: null, shapeValid: false }],
      4000,
      2000,
    );
    NodeAssert.equal(uncertain.aggregateNativeGeneratedTokensPerSecond, null);
    NodeAssert.equal(uncertain.knownGeneratedTokens, 100);
    NodeAssert.equal(uncertain.needsDrainCheck, true);
  },
);

NodeTest.test(
  "cooperative flock persists in parent until released and refuses another client",
  () => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-leaf-lock-"));
    try {
      const lock = NodePath.join(root, "wave.lock");
      const release = lockBatch(lock);
      try {
        NodeAssert.throws(() => lockBatch(lock), /lock unavailable/);
        NodeAssert.throws(
          () => NodeChildProcess.execFileSync("flock", ["-n", lock, "true"]),
          /failed/i,
        );
      } finally {
        release();
      }
      const again = lockBatch(lock);
      again();
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  },
);

NodeTest.test(
  "observed b13837 partial sentinel -1 is not a slot reservation; final exact slot and counts are required",
  async () => {
    const payload = sse(
      frame('{"label":', -1, { tokens_predicted: 1 }),
      frame('"red","values":', -1, { tokens_predicted: 2 }),
      frame("[1]}", -1, { tokens_predicted: 3 }),
      final(1, { tokens_predicted: 4 }),
    );
    const observed = await runWave({
      batch: tasks(),
      profile,
      run: true,
      ...harness({ onStream: () => response(payload) }),
    });
    NodeAssert.equal(observed.results[0].status, "expected_exact");
    NodeAssert.equal(observed.results[0].slot, 1);
    NodeAssert.equal(observed.results[0].usage.generatedTokens, 4);
    NodeAssert.ok(observed.results[0].visibleTtftMs !== null);
    for (const bad of [
      sse(frame(JSON.stringify(correct), -1), final(-1)),
      sse(frame(JSON.stringify(correct), -2), final(1)),
      sse(
        frame(JSON.stringify(correct), 0, { tokens_predicted: 10 }),
        final(0, { tokens_predicted: 8 }),
      ),
      sse(frame(JSON.stringify(correct), 0, { tokens_evaluated: 999 }), final(0)),
      sse(frame(JSON.stringify(correct), 0), final(1)),
    ]) {
      const result = await runWave({
        batch: tasks(),
        profile,
        run: true,
        ...harness({ onStream: () => response(bad) }),
      });
      NodeAssert.equal(result.results[0].status, "needs_drain_check");
      NodeAssert.equal(result.results[0].usage, null);
    }
  },
);

NodeTest.test(
  "direct loopback HTTP refuses redirects, unexpected methods, duplicate metadata, and whole-stream timeout",
  async () => {
    const key = "test-key-1234567890123456";
    let requests = 0;
    const server = NodeHttp.createServer((req, res) => {
      requests++;
      NodeAssert.equal(req.headers.authorization, "Bearer " + key);
      if (req.url === "/health") {
        res.setHeader("Content-Type", "application/json");
        res.end('{"status":"ok"}');
      } else if (req.url === "/props") {
        res.writeHead(302, { Location: "http://127.0.0.1:" + server.address().port + "/health" });
        res.end();
      } else if (req.url === "/slots") {
        res.setHeader("Content-Type", "application/json");
        res.end('[{"id":0,"n_ctx":4096,"is_processing":false}]');
      } else if (req.url === "/v1/models") {
        res.setHeader("Content-Type", "application/json");
        res.end('{"count":1,"count":2}');
      } else if (req.url === "/completion") {
        // Keep the HTTP body incomplete until the request deadline aborts it.
        req.resume();
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write("data: ");
        const fallback = setTimeout(() => res.end("{}\n\n"), 500);
        res.once("close", () => clearTimeout(fallback));
      } else {
        res.writeHead(500);
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    try {
      NodeAssert.deepEqual(await readLocalJson(port, "/health", key), { status: "ok" });
      await NodeAssert.rejects(readLocalJson(port, "/props", key), /request refused/);
      NodeAssert.equal(requests, 2, "redirect must not be followed");
      NodeAssert.deepEqual(await readLocalJson(port, "/slots", key), [
        { id: 0, n_ctx: 4096, is_processing: false },
      ]);
      await NodeAssert.rejects(readLocalJson(port, "/v1/models", key), /metadata JSON/);
      NodeAssert.throws(() => requestLocal(port, "/slots", key, {}, 100), /scope/);
      NodeAssert.throws(() => requestLocal(port, "/health?redirect", key, undefined, 100), /scope/);
      const streaming = await requestLocal(
        port,
        "/completion",
        key,
        { prompt: [1], n_predict: 1 },
        80,
      );
      await NodeAssert.rejects(async () => {
        for await (const _ of streaming.body) {
          /* observed prefix does not mean completion */
        }
      });
      NodeAssert.equal(requests, 5);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

NodeTest.test(
  "explicit parent system prompt matches an existing lane; status telemetry cannot control inference",
  async () => {
    const batch = { ...tasks(), systemPrompt: "Exact authorized local parent system message." };
    const transport = harness();
    const seen = [];
    let observedPrompt;
    const json = async (route, payload) => {
      if (route === "/apply-template") observedPrompt = payload.messages[0].content;
      return transport.json(route, payload);
    };
    const result = await runWave({
      batch,
      profile,
      run: true,
      ...transport,
      json,
      onEvent: (event) => {
        seen.push(event);
        if (event.type === "worker_progress") throw new Error("observer failure");
      },
    });
    NodeAssert.equal(observedPrompt, batch.systemPrompt);
    NodeAssert.equal(result.results[0].status, "expected_exact");
    NodeAssert.deepEqual(
      seen.map((event) => event.type),
      ["batch_start", "worker_start", "worker_progress", "worker_done", "batch_done"],
    );
    NodeAssert.ok(!JSON.stringify(seen).includes(batch.systemPrompt));
    NodeAssert.ok(!JSON.stringify(seen).includes("Synthetic label and values"));
    NodeAssert.equal(seen.find((event) => event.type === "worker_done").finishReason, "eos");
  },
);

NodeTest.test(
  "authenticated post-wave inventory/idle check blocks candidates on busy, changed identity, or unavailable metadata",
  async () => {
    for (const kind of ["busy", "alias", "slot", "unavailable"]) {
      const transport = harness();
      const events = [];
      const json = async (route, body) => {
        if (transport.counts().generationCount > 0) {
          if (kind === "busy" && route === "/slots")
            return [
              { id: 0, n_ctx: 4096, is_processing: true },
              { id: 1, n_ctx: 4096, is_processing: false },
            ];
          if (kind === "alias" && route === "/props")
            return {
              model_alias: "foreign",
              total_slots: 2,
              default_generation_settings: { n_ctx: 4096 },
            };
          if (kind === "slot" && route === "/slots")
            return [
              { id: 0, n_ctx: 4096, is_processing: false },
              { id: 2, n_ctx: 4096, is_processing: false },
            ];
          if (kind === "unavailable" && route === "/health")
            throw new Error("metadata unavailable");
        }
        return transport.json(route, body);
      };
      const result = await runWave({
        batch: tasks(2),
        profile,
        run: true,
        ...transport,
        json,
        onEvent: (event) => events.push(event),
      });
      NodeAssert.equal(result.status, "needs_drain_check", kind);
      NodeAssert.equal(result.summary.postWaveVerified, false);
      NodeAssert.equal(result.summary.needsDrainCheck, true);
      NodeAssert.equal(result.summary.usageCoverage, 2, "known terminal accounting retained");
      NodeAssert.equal(
        result.summary.shapeValidTasks,
        0,
        "do not admit candidates after failed boundary",
      );
      NodeAssert.equal(transport.counts().generationCount, 2, "no retries");
      for (const row of result.results) {
        NodeAssert.equal(row.status, "needs_drain_check");
        NodeAssert.equal(row.previousStatus, "expected_exact");
        NodeAssert.equal(row.candidate, undefined);
      }
      NodeAssert.deepEqual(
        events.filter((e) => e.type === "worker_done").map((e) => e.status),
        ["needs_drain_check", "needs_drain_check"],
      );
    }
  },
);

NodeTest.test(
  "hung post-wave metadata has a bounded deadline and never releases a candidate",
  async () => {
    const transport = harness();
    const json = (route, body) =>
      transport.counts().generationCount && route === "/health"
        ? new Promise(() => {})
        : transport.json(route, body);
    const result = await runWave({
      batch: tasks(),
      profile,
      ...transport,
      run: true,
      json,
      postWaveTimeoutMs: 20,
    });
    NodeAssert.equal(result.status, "needs_drain_check");
    NodeAssert.equal(result.summary.postWaveVerified, false);
    NodeAssert.equal(result.summary.postWaveReason, "Post-wave metadata deadline exceeded");
    NodeAssert.equal(result.results[0].candidate, undefined);
    NodeAssert.equal(transport.counts().generationCount, 1);
  },
);
