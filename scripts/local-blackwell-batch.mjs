// Optional dedicated text-only leaf wave. No T3 session, tools, file edits, retries, or engine control.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { buildProfile, keyFileContents, verifyLlamaMetadata } from "./local-blackwell-profile.mjs";
import { Guard } from "./local-worker-pilot/stream-json-guard-ts-v1/streamGuard.ts";
import { readLocalJson, requestLocal } from "./local-blackwell-http.mjs";

const MAX_INPUT_BYTES = 256 * 1024;
const MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_STREAM_BYTES = 2 * 1024 * 1024;
const MAX_FRAME_BYTES = 128 * 1024;
const MAX_TASKS = 24;
const MAX_PREFLIGHT_IN_FLIGHT = 4;
const CONTEXT_RESERVE = 128;
const MIN_OUTPUT_TOKENS = 16;
const encoder = new TextEncoder();
const own = (obj, key) => Object.hasOwn(obj, key);
const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const safeInt = (x, low = 0, high = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(x) && x >= low && x <= high;
const finite = (x) => typeof x === "number" && Number.isFinite(x);
const elapsed = (now, since) => Math.max(0, now() - since);
const ms = (x) => (finite(x) ? Math.round(x * 1000) / 1000 : null);
const rate = (count, duration) => (duration > 0 ? ms((1000 * count) / duration) : null);
class WaveError extends Error {}
function requireIt(ok, reason) {
  if (!ok) throw new WaveError(reason);
}
function exactKeys(obj, required, optional = []) {
  return (
    record(obj) &&
    required.every((k) => own(obj, k)) &&
    Object.keys(obj).every((k) => required.includes(k) || optional.includes(k))
  );
}
function validText(s, max) {
  return typeof s === "string" && s.isWellFormed() && encoder.encode(s).length <= max;
}
function safeField(name) {
  return (
    /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(name) &&
    !["__proto__", "prototype", "constructor"].includes(name)
  );
}

/** Validate a small, parent-authored schema subset; unsupported keywords fail before inference. */
export function compileSchema(schema) {
  let nodes = 0;
  function validateSpec(spec, depth) {
    requireIt(record(spec) && depth <= 6 && ++nodes <= 96, "Schema complexity exceeded");
    const type = spec.type;
    if (type === "object") {
      requireIt(
        exactKeys(spec, ["type", "properties", "required", "additionalProperties"]) &&
          record(spec.properties) &&
          spec.additionalProperties === false &&
          Array.isArray(spec.required),
        "Object schemas require all keys and additionalProperties:false",
      );
      const keys = Object.keys(spec.properties);
      requireIt(
        keys.length > 0 &&
          keys.length <= 16 &&
          keys.every(safeField) &&
          spec.required.length === keys.length &&
          new Set(spec.required).size === keys.length &&
          keys.every((k) => spec.required.includes(k)),
        "Invalid exact object field set",
      );
      const children = keys.map((k) => [k, validateSpec(spec.properties[k], depth + 1)]);
      return (value) =>
        exactKeys(value, keys) && children.every(([k, validator]) => validator(value[k]));
    }
    if (type === "array") {
      requireIt(
        exactKeys(spec, ["type", "items", "minItems", "maxItems"]) &&
          safeInt(spec.minItems, 0, 16) &&
          safeInt(spec.maxItems, spec.minItems, 16),
        "Array schemas require bounded item counts",
      );
      const child = validateSpec(spec.items, depth + 1);
      return (value) =>
        Array.isArray(value) &&
        value.length >= spec.minItems &&
        value.length <= spec.maxItems &&
        value.every(child);
    }
    if (type === "string") {
      if (own(spec, "enum")) {
        requireIt(
          exactKeys(spec, ["type", "enum"]) &&
            Array.isArray(spec.enum) &&
            spec.enum.length > 0 &&
            spec.enum.length <= 32 &&
            spec.enum.every((x) => validText(x, 256)) &&
            new Set(spec.enum).size === spec.enum.length,
          "Invalid string enum",
        );
        const values = new Set(spec.enum);
        return (value) => typeof value === "string" && values.has(value);
      }
      requireIt(
        exactKeys(spec, ["type", "minLength", "maxLength"]) &&
          safeInt(spec.minLength, 0, 1024) &&
          safeInt(spec.maxLength, spec.minLength, 1024),
        "String schemas require a bounded length or an exact enum",
      );
      return (value) => {
        if (!validText(value, 4096)) return false;
        const length = Array.from(value).length;
        return length >= spec.minLength && length <= spec.maxLength;
      };
    }
    if (type === "integer" || type === "number") {
      requireIt(
        exactKeys(spec, ["type", "minimum", "maximum"]) &&
          finite(spec.minimum) &&
          finite(spec.maximum) &&
          spec.minimum <= spec.maximum &&
          Math.abs(spec.minimum) <= 1e9 &&
          Math.abs(spec.maximum) <= 1e9 &&
          (type !== "integer" ||
            (Number.isSafeInteger(spec.minimum) && Number.isSafeInteger(spec.maximum))),
        "Numeric schemas require finite bounded range",
      );
      return (value) =>
        finite(value) &&
        (type !== "integer" || Number.isSafeInteger(value)) &&
        value >= spec.minimum &&
        value <= spec.maximum;
    }
    requireIt(
      type === "boolean" && exactKeys(spec, ["type"]),
      "Unsupported schema keyword or type",
    );
    return (value) => typeof value === "boolean";
  }
  requireIt(schema?.type === "object", "Leaf output must be one object");
  const validate = validateSpec(schema, 0);
  requireIt(validText(JSON.stringify(schema), 8192), "Schema too large");
  return validate;
}

export function validateBatch(batch, profile) {
  requireIt(
    exactKeys(batch, ["schema", "tasks"], ["systemPrompt"]) &&
      Array.isArray(batch.tasks) &&
      batch.tasks.length > 0 &&
      batch.tasks.length <= Math.min(MAX_TASKS, profile.slots),
    "Supply one compact wave no larger than the configured slots",
  );
  requireIt(
    !own(batch, "systemPrompt") ||
      (validText(batch.systemPrompt, 4096) && batch.systemPrompt.trim()),
    "Invalid explicit parent-owned system prompt",
  );
  const validate = compileSchema(batch.schema);
  const ids = new Set();
  for (const task of batch.tasks) {
    requireIt(
      exactKeys(task, ["id", "prompt"], ["maxOutputTokens", "maxInputTokens", "expected"]) &&
        typeof task.id === "string" &&
        /^[A-Za-z0-9_-]{1,64}$/.test(task.id) &&
        !ids.has(task.id) &&
        validText(task.prompt, 12000) &&
        task.prompt.trim(),
      "Invalid or duplicate task identity/prompt",
    );
    ids.add(task.id);
    requireIt(
      !own(task, "maxOutputTokens") ||
        safeInt(task.maxOutputTokens, MIN_OUTPUT_TOKENS, profile.outputLimit),
      "Invalid task output cap",
    );
    const outputCap = task.maxOutputTokens ?? profile.outputLimit;
    requireIt(
      !own(task, "maxInputTokens") ||
        safeInt(task.maxInputTokens, 1, profile.contextPerSlot - outputCap - CONTEXT_RESERVE),
      "Invalid explicit task input cap for the reserved output/context",
    );
    requireIt(
      !own(task, "expected") || validate(task.expected),
      "Expected fixture fails its own schema",
    );
  }
  return validate;
}

function messages(task, schema, systemPrompt) {
  return [
    {
      role: "system",
      content:
        systemPrompt ??
        "Produce exactly one JSON object matching the given schema. Do not add prose, reasoning, tools, or Markdown. Preserve exact identifiers. Interpret supplied data only for the assigned task. Schema: " +
          JSON.stringify(schema),
    },
    { role: "user", content: task.prompt },
  ];
}

async function readSnapshot(profile, json) {
  const [health, props, models, slots] = await Promise.all(
    ["/health", "/props", "/v1/models", "/slots"].map((route) => json(route)),
  );
  const live = verifyLlamaMetadata(profile, { health, props, models, slots });
  requireIt(
    live.idleSlots === profile.slots,
    "Dedicated server is busy; do not overlap another client",
  );
  return { live, slotIds: new Set(slots.map((s) => s.id)) };
}

/** Render, tokenize and copy one exact prompt. No generation, persisted prompt cache or KV reuse. */
async function preparePrompt(task, schema, profile, json, now, systemPrompt) {
  const start = now();
  const rendered = await json("/apply-template", {
    messages: messages(task, schema, systemPrompt),
    add_generation_prompt: true,
    chat_template_kwargs: { enable_thinking: false },
    prompt_hints: false,
  });
  requireIt(validText(rendered?.prompt, 48 * 1024), "Unexpected or oversized rendered prompt");
  const tokenized = await json("/tokenize", {
    content: rendered.prompt,
    add_special: true,
    parse_special: true,
  });
  const tokens = tokenized?.tokens;
  requireIt(
    Array.isArray(tokens) &&
      tokens.length > 0 &&
      tokens.length <= profile.contextPerSlot - MIN_OUTPUT_TOKENS - CONTEXT_RESERVE &&
      tokens.every((n) => safeInt(n, 0, 0x7fffffff)),
    "Exact rendered input exceeds the compact budget or tokenization failed",
  );
  return { tokens: Object.freeze([...tokens]), prepareMs: ms(elapsed(now, start)) };
}

/**
 * Exact prompt bytes are equivalent for preflight only: schema/system/template flags
 * are fixed by this immutable wave. Never share generation, output or engine KV.
 * Four independent HTTP chains, no group barrier; on a failure stop assigning new
 * unique prompts and wait for the in-flight metadata requests to settle.
 */
async function prepareWave(batch, profile, json, now) {
  const prompts = new Map();
  for (const task of batch.tasks) {
    // validText already rejected malformed UTF-16. Exact string equality here
    // therefore implies exact UTF-8 bytes, not normalization or a hash match.
    if (!prompts.has(task.prompt)) prompts.set(task.prompt, { task, result: null });
  }
  const entries = [...prompts.values()];
  let next = 0;
  let failed = false;
  let failure;
  const worker = async () => {
    while (!failed && next < entries.length) {
      const entry = entries[next++];
      try {
        entry.result = await preparePrompt(
          entry.task,
          batch.schema,
          profile,
          json,
          now,
          batch.systemPrompt,
        );
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(MAX_PREFLIGHT_IN_FLIGHT, entries.length) }, worker),
  );
  if (failed) throw failure;
  const prepared = batch.tasks.map((task) => {
    const { tokens, prepareMs } = prompts.get(task.prompt).result;
    const outputCap = task.maxOutputTokens ?? profile.outputLimit;
    const inputCap = task.maxInputTokens ?? profile.inputLimit;
    requireIt(
      tokens.length <= inputCap,
      "Exact rendered input exceeds the compact budget or tokenization failed",
    );
    requireIt(
      tokens.length + outputCap + CONTEXT_RESERVE <= profile.contextPerSlot,
      "Context/output reserve violation",
    );
    return { task, tokens, outputCap, inputCap, prepareMs };
  });
  return {
    prepared,
    preflight: Object.freeze({
      uniquePrompts: entries.length,
      reusedPreparations: batch.tasks.length - entries.length,
    }),
  };
}

function nativeBody(prepared, schema, model) {
  return {
    model,
    prompt: [...prepared.tokens],
    n_predict: prepared.outputCap,
    json_schema: schema,
    stream: true,
    temperature: 0,
    cache_prompt: false,
    ignore_eos: false,
    stop: [],
    response_fields: [
      "index",
      "content",
      "id_slot",
      "stop",
      "model",
      "tokens_predicted",
      "tokens_evaluated",
      "truncated",
      "stop_type",
      "timings",
    ],
  };
}

/** Parse native SSE data as bounded, well-formed UTF-8; require complete event delimiters. */
export async function* nativeFrames(stream) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  let data = [];
  let bytes = 0;
  let events = 0;
  function parseLine(line) {
    if (line.endsWith("\r")) line = line.slice(0, -1);
    if (line.startsWith(":")) return null;
    if (line === "") {
      if (!data.length) return null;
      const message = data.join("\n");
      data = [];
      requireIt(++events <= 4096, "Too many SSE events");
      return message;
    }
    requireIt(line.startsWith("data:"), "Unknown SSE field");
    requireIt(data.length < 16, "Too many SSE data lines");
    data.push(line.slice(5).replace(/^ /, ""));
    requireIt(encoder.encode(data.join("\n")).length <= MAX_FRAME_BYTES, "SSE event too large");
    return null;
  }
  for await (const chunk of stream) {
    requireIt(chunk instanceof Uint8Array, "Invalid SSE bytes");
    bytes += chunk.byteLength;
    requireIt(bytes <= MAX_STREAM_BYTES, "SSE stream too large");
    pending += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = pending.indexOf("\n")) !== -1) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      requireIt(encoder.encode(line).length <= MAX_FRAME_BYTES, "SSE line too large");
      const event = parseLine(line);
      if (event !== null) yield event;
    }
    requireIt(encoder.encode(pending).length <= MAX_FRAME_BYTES, "SSE line too large");
  }
  pending += decoder.decode();
  requireIt(pending === "" && data.length === 0, "Incomplete SSE event");
}

function strictObject(text, maxBytes) {
  const guard = new Guard({ maxBytes });
  requireIt(
    guard.feed(encoder.encode(text)).status !== "REJECT" &&
      guard.finish().status === "VALID_SYNTAX",
    "Malformed or duplicate-key JSON",
  );
  return JSON.parse(text);
}

async function generate(prepared, schema, profile, slotIds, validate, stream, now, notify) {
  const start = now();
  let first = null;
  let lastProgress = -Infinity;
  let outputChars = 0;
  let slot = null;
  let observedGenerated = 0;
  let terminal = null;
  let terminalUsage = null;
  const guard = new Guard({ maxBytes: MAX_OUTPUT_BYTES });
  let rejection = false;
  let streamIssue = null;
  const chunks = [];
  let done = false;
  const base = {
    id: prepared.task.id,
    inputTokens: prepared.tokens.length,
    prepareMs: prepared.prepareMs,
    outputCap: prepared.outputCap,
    expectedFixture: own(prepared.task, "expected"),
  };
  const finish = (status, extra = {}) => ({
    ...base,
    status,
    slot,
    elapsedMs: ms(elapsed(now, start)),
    visibleTtftMs: first === null ? null : ms(first - start),
    usage: terminalUsage,
    finishReason: terminalUsage === null ? null : (terminal?.stop_type ?? null),
    ...extra,
  });
  try {
    notify("worker_start", { inputTokens: prepared.tokens.length, outputCap: prepared.outputCap });
    const response = await stream(nativeBody(prepared, schema, profile.model));
    requireIt(
      response?.ok &&
        response.body &&
        response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
          "text/event-stream",
      "Native completion response unavailable",
    );
    for await (const data of nativeFrames(response.body)) {
      if (data === "[DONE]") {
        requireIt(terminal && !done, "Unexpected DONE marker");
        done = true;
        continue;
      }
      // Drain bounded valid SSE even when a frame cannot be admitted. An invalid
      // candidate is not a reason to disconnect a still-running engine request.
      try {
        requireIt(!done && !terminal, "Unexpected data after terminal");
        const frame = strictObject(data, MAX_FRAME_BYTES);
        requireIt(frame.index === 0, "Unexpected native stream index");
        requireIt(
          typeof frame.stop === "boolean" && validText(frame.content, MAX_OUTPUT_BYTES),
          "Unexpected native frame content/stop type",
        );
        // Observed b13837 emits -1 on partial frames and actual slot ID only
        // on the terminal. This sentinel never supplies capacity or release evidence.
        const unassignedPartial = frame.stop === false && frame.id_slot === -1;
        requireIt(
          unassignedPartial ||
            (safeInt(frame.id_slot) &&
              slotIds.has(frame.id_slot) &&
              (slot === null || slot === frame.id_slot)),
          "Unexpected native slot identity",
        );
        if (!unassignedPartial) slot = frame.id_slot;
        requireIt(
          safeInt(frame.tokens_predicted, observedGenerated) &&
            frame.tokens_evaluated === prepared.tokens.length,
          "Unexpected native token accounting",
        );
        observedGenerated = frame.tokens_predicted;
        if (frame.content) {
          const measured = now();
          if (first === null) first = measured;
          outputChars += frame.content.length;
          if (measured - lastProgress >= 250) {
            notify("worker_progress", {
              elapsedMs: ms(measured - start),
              visibleTtftMs: ms(first - start),
              outputChars,
              generatedTokensReported: observedGenerated,
            });
            lastProgress = measured;
          }
          if (!rejection && !streamIssue) {
            const observed = guard.feed(encoder.encode(frame.content));
            if (observed.status === "REJECT") rejection = true;
            else chunks.push(frame.content);
          }
        }
        if (frame.stop) terminal = frame;
      } catch (error) {
        streamIssue ??= error instanceof WaveError ? error.message : "Malformed native frame";
      }
    }
    requireIt(
      terminal &&
        terminal.model === profile.model &&
        terminal.tokens_evaluated === prepared.tokens.length &&
        safeInt(terminal.tokens_predicted) &&
        typeof terminal.truncated === "boolean" &&
        ["eos", "word", "limit"].includes(terminal.stop_type),
      "Unverified native terminal accounting",
    );
    terminalUsage = {
      generatedTokens: terminal.tokens_predicted,
      promptTokens: terminal.tokens_evaluated,
      nativeDecodeTokensPerSecond:
        finite(terminal.timings?.predicted_per_second) && terminal.timings.predicted_per_second >= 0
          ? terminal.timings.predicted_per_second
          : null,
      nativeDecodeMs:
        finite(terminal.timings?.predicted_ms) && terminal.timings.predicted_ms >= 0
          ? terminal.timings.predicted_ms
          : null,
    };
    if (streamIssue) {
      terminalUsage = null;
      return finish("needs_drain_check", { reason: streamIssue });
    }
    if (
      terminal.truncated ||
      terminal.tokens_predicted > prepared.outputCap ||
      terminal.stop_type !== "eos"
    )
      return finish("rejected_finish");
    if (rejection || guard.finish().status !== "VALID_SYNTAX") return finish("invalid_json");
    const value = JSON.parse(chunks.join(""));
    if (!validate(value)) return finish("invalid_schema");
    if (base.expectedFixture && !NodeUtil.isDeepStrictEqual(value, prepared.task.expected))
      return finish("expected_mismatch", { shapeValid: true });
    return finish(base.expectedFixture ? "expected_exact" : "shape_only", {
      shapeValid: true,
      candidate: value,
    });
  } catch (error) {
    // No retry, output guessing, or subsequent slot admission. A transport abort
    // or disconnect is not physical drain evidence.
    return finish("needs_drain_check", {
      reason:
        streamIssue ??
        (error instanceof WaveError ? error.message : "Native transport or parser failure"),
    });
  }
}

export function summarizeWave(results, wallMs, generationMs) {
  const completeCoverage = results.every((r) => r.usage !== null);
  const knownGeneratedTokens = results.reduce((n, r) => n + (r.usage?.generatedTokens ?? 0), 0);
  const shaped = results.filter((r) => r.shapeValid).length;
  const expected = results.filter((r) => r.expectedFixture).length;
  const exact = results.filter((r) => r.status === "expected_exact").length;
  return {
    wallMs: ms(wallMs),
    generationWallMs: ms(generationMs),
    tasks: results.length,
    distinctReportedSlots: new Set(results.flatMap((r) => (r.slot === null ? [] : [r.slot]))).size,
    usageCoverage: results.filter((r) => r.usage !== null).length,
    knownGeneratedTokens,
    aggregateNativeGeneratedTokensPerSecond: completeCoverage
      ? rate(knownGeneratedTokens, generationMs)
      : null,
    aggregateEndToEndGeneratedTokensPerSecond: completeCoverage
      ? rate(knownGeneratedTokens, wallMs)
      : null,
    shapeValidTasks: shaped,
    shapeValidTasksPerSecond: rate(shaped, wallMs),
    expectedFixtureTasks: expected,
    expectedExactTasks: exact,
    expectedExactTasksPerSecond: expected ? rate(exact, wallMs) : null,
    needsDrainCheck: results.some((r) => r.status === "needs_drain_check"),
  };
}

/** One explicit wave, no queued second wave/slot reuse. Injectable transport for offline tests. */
export async function runWave({
  batch,
  profile,
  json,
  stream,
  run = false,
  onEvent,
  postWaveTimeoutMs = 6000,
  now = () => performance.now(),
}) {
  requireIt(safeInt(postWaveTimeoutMs, 1, 6000), "Invalid post-wave metadata deadline");
  const begin = now();
  const notify = (type, detail) => {
    if (typeof onEvent !== "function") return;
    // Advisory numeric/status events must never control inference.
    try {
      const value = onEvent({ type, ...detail });
      if (value && typeof value.catch === "function") void value.catch(() => {});
    } catch {}
  };
  requireIt(
    profile.engine === "llama",
    "Native leaf wave supports only the approved llama profile",
  );
  // Snapshot parent-approved tasks/schema before asynchronous preparation.
  batch = structuredClone(batch);
  const validate = validateBatch(batch, profile);
  await readSnapshot(profile, json);
  // All per-task token limits are checked before any independent generation.
  const { prepared, preflight } = await prepareWave(batch, profile, json, now);
  const plan = prepared.map((p) => ({
    id: p.task.id,
    inputTokens: p.tokens.length,
    inputCap: p.inputCap,
    outputCap: p.outputCap,
    prepareMs: p.prepareMs,
  }));
  if (!run)
    return { status: "prepared_only", prepareWallMs: ms(elapsed(now, begin)), preflight, plan };
  requireIt(typeof stream === "function", "Missing native stream transport");
  const snapshot = await readSnapshot(profile, json);
  const generationStart = now();
  notify("batch_start", {
    count: prepared.length,
    prepareWallMs: ms(elapsed(now, begin)),
    preflight,
  });
  let results = await Promise.all(
    prepared.map((p, index) =>
      generate(p, batch.schema, profile, snapshot.slotIds, validate, stream, now, (type, detail) =>
        notify(type, { id: p.task.id, worker: index + 1, ...detail }),
      ),
    ),
  );
  const generationMs = elapsed(now, generationStart);
  const postStart = now();
  let postWaveVerified = false;
  let postWaveReason = null;
  let postTimer;
  try {
    const post = await Promise.race([
      readSnapshot(profile, json),
      new Promise((_, reject) => {
        postTimer = setTimeout(
          () => reject(new WaveError("Post-wave metadata deadline exceeded")),
          postWaveTimeoutMs,
        );
      }),
    ]);
    requireIt(
      post.slotIds.size === snapshot.slotIds.size &&
        [...snapshot.slotIds].every((id) => post.slotIds.has(id)),
      "Post-wave slot inventory differs",
    );
    postWaveVerified = true;
  } catch (error) {
    postWaveReason = error instanceof WaveError ? error.message : "Post-wave metadata unavailable";
  } finally {
    if (postTimer !== undefined) clearTimeout(postTimer);
  }
  const postWaveCheckMs = ms(elapsed(now, postStart));
  if (!postWaveVerified) {
    // Terminal accounting remains useful, but a post-wave boundary failure
    // prevents candidate promotion. Never reuse capacity or retry here.
    results = results.map(({ candidate: _discard, shapeValid: _shape, ...result }) => ({
      ...result,
      previousStatus: result.status,
      status: "needs_drain_check",
      reason: result.reason ?? postWaveReason,
    }));
  }
  results.forEach((result, index) =>
    notify("worker_done", {
      id: result.id,
      worker: index + 1,
      status: result.status,
      slot: result.slot,
      elapsedMs: result.elapsedMs,
      visibleTtftMs: result.visibleTtftMs,
      usage: result.usage,
      finishReason: result.finishReason,
      reason: result.reason,
    }),
  );
  const summary = {
    ...summarizeWave(results, elapsed(now, begin), generationMs),
    preflight,
    postWaveVerified,
    postWaveCheckMs,
    postWaveReason,
  };
  notify("batch_done", { summary });
  return {
    status: summary.needsDrainCheck ? "needs_drain_check" : "review_candidates_only",
    plan,
    results,
    summary,
  };
}

export function lockBatch(path) {
  requireIt(NodePath.isAbsolute(path), "Use the absolute cooperative batch lock path");
  const fd = NodeFS.openSync(
    path,
    NodeFS.constants.O_CREAT | NodeFS.constants.O_RDWR | NodeFS.constants.O_NOFOLLOW,
    0o600,
  );
  try {
    const st = NodeFS.fstatSync(fd);
    requireIt(
      st.isFile() && st.uid === process.getuid() && (st.mode & 0o022) === 0,
      "Batch lock must be a private-owner regular file",
    );
    // Child inherits the same open file description. The lock persists until the parent closes it.
    NodeChildProcess.execFileSync("flock", ["-n", "3"], {
      stdio: ["ignore", "ignore", "ignore", fd],
      timeout: 3000,
    });
    return () => NodeFS.closeSync(fd);
  } catch {
    NodeFS.closeSync(fd);
    throw new Error("Cooperative batch lock unavailable");
  }
}

function localTransport(port, key) {
  return {
    json: (route, body) => readLocalJson(port, route, key, body, 5000),
    stream: (body) => requestLocal(port, "/completion", key, body, 120000),
  };
}

async function main() {
  const { values: a } = NodeUtil.parseArgs({
    options: {
      model: { type: "string" },
      slots: { type: "string", default: "16" },
      port: { type: "string", default: "8081" },
      "key-file": { type: "string" },
      "lock-file": { type: "string" },
      tasks: { type: "string" },
      run: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (a.help) {
    console.log(
      "node scripts/local-blackwell-batch.mjs --model EXACT_ALIAS --tasks FILE --key-file ABS_PATH --lock-file ABS_PATH [--port 8081 --slots 16 --run]",
    );
    return;
  }
  const profile = buildProfile({ engine: "llama", model: a.model, slots: a.slots, port: a.port });
  const file = NodeFS.lstatSync(a.tasks ?? "");
  requireIt(file.isFile() && file.size <= MAX_INPUT_BYTES, "Task file invalid or oversized");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(NodeFS.readFileSync(a.tasks));
  const batch = strictObject(text, MAX_INPUT_BYTES);
  const key = keyFileContents(a["key-file"] ?? "");
  const release = lockBatch(a["lock-file"] ?? "");
  try {
    const output = await runWave({
      batch,
      profile,
      run: a.run ?? false,
      ...localTransport(profile.port, key),
    });
    console.log(JSON.stringify(output, null, 2));
    if (output.status === "needs_drain_check") process.exitCode = 3;
    else if (output.results?.some((r) => !["shape_only", "expected_exact"].includes(r.status)))
      process.exitCode = 2;
  } finally {
    release();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (e) {
    console.error(
      "Compact local wave refused:",
      e instanceof WaveError ? e.message : (e?.name ?? "unknown error"),
    );
    process.exitCode = 1;
  }
}
