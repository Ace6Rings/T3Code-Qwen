/** PolyStrata final SSE timing fields, from the decoder's own clock; no text is retained. */
export interface LocalGenerationMetrics {
  readonly decodeTokensPerSecond: number;
  readonly decodeMs: number;
  readonly prefillTokensPerSecond: number | null;
  readonly prefillMs: number | null;
  readonly cachedTokens: number | null;
  readonly promptTokens: number | null;
  readonly apiOutputTokens: number | null;
}
const finite = (x: unknown): number | null =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
const record = (x: unknown): Record<string, unknown> | null =>
  x !== null && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : null;
const count = (x: unknown): number | null =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;

/** Never recompute from predicted_n: it is API output, not accepted engine tokens. */
export function parseLocalGenerationMetrics(frame: unknown): LocalGenerationMetrics | null {
  const body = record(frame);
  if (!body || !Array.isArray(body.choices) || body.choices.length !== 1) return null;
  const choice = record(body.choices[0]);
  const finish = choice?.finish_reason;
  if (finish !== "stop" && finish !== "length" && finish !== "tool_calls") return null;
  const t = record(body.timings);
  const decodeTokensPerSecond = finite(t?.predicted_per_second);
  const decodeMs = finite(t?.predicted_ms);
  const apiOutputTokens = count(t?.predicted_n);
  if (!decodeTokensPerSecond || !decodeMs || apiOutputTokens === null || apiOutputTokens < 2) return null;
  return {
    decodeTokensPerSecond,
    decodeMs,
    prefillTokensPerSecond: finite(t?.prompt_per_second),
    prefillMs: finite(t?.prompt_ms),
    cachedTokens: count(t?.cache_n),
    promptTokens: count(t?.prompt_n),
    apiOutputTokens,
  };
}

/** Byte-exact pass-through. Parse at most one bounded SSE line; never buffer a whole response. */
export function observeLocalGenerationMetrics(
  body: ReadableStream<Uint8Array>,
  publish: (metrics: LocalGenerationMetrics) => void,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const maxLine = 64 * 1024;
  let line = "";
  let skip = false;
  let reported = false;
  const receive = (chunk: string) => {
    if (reported) return;
    let cursor = 0;
    while (cursor < chunk.length) {
      const end = chunk.indexOf("\n", cursor);
      const fragment = chunk.slice(cursor, end < 0 ? undefined : end);
      if (!skip) {
        if (line.length + fragment.length <= maxLine) line += fragment;
        else { line = ""; skip = true; }
      }
      if (end < 0) break;
      if (!skip && line.startsWith("data:")) {
        const data = line.slice(5).trim();
        if (data.includes('"timings"')) {
          try {
            const metrics = parseLocalGenerationMetrics(JSON.parse(data));
            if (metrics) {
              reported = true;
              // Failure to collect optional telemetry cannot affect inference.
              try { publish(metrics); } catch { /* non-blocking observer */ }
            }
          } catch { /* malformed SSE never changes the actual response */ }
        }
      }
      line = "";
      skip = false;
      cursor = end + 1;
      if (reported) break;
    }
  };
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      if (!reported) receive(decoder.decode(chunk, { stream: true }));
    },
    flush() { if (!reported) receive(decoder.decode() + "\n"); },
  }));
}
