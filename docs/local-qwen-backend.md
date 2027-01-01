# Basalt / Blackwell pilot

See the separate [CUDA architecture and backend profile matrix](local-cuda-architecture-profiles.md) for compute capability targets, exact measured GPU and model quality/throughput evidence, and unqualified alternatives.

Inherits identical generic `main` harness, no engine or quant selected automatically. Use exact approved local provider/model, a dedicated OpenCode 2.7+ profile, local loopback only and the same [side-by-side instructions](local-qwen-side-by-side.md). Compare shared deferred MCP and deterministic title settings before modifying any backend flags.

Do not enable the PolyStrata timing observer on Basalt. Unless the exact Basalt release has a verified documented native decoder timing API/field and the value is independently matched to native timings, leave `generationMetricsModel` unset and report decode rate as unavailable in T3. Do not estimate tokens from characters or attribute PolyStrata-specific data to Basalt. A native adapter can be added as a separate documented choice after measurement. Full-task elapsed, correctness and independently measured runtime rate can still be useful without T3 timing integration.

Record exact GPU/driver, engine version, model hash/quant, context, resident session and approved settings. Compare one variable per run and preserve the memory floor. No embedded host paths, model data, secrets or automatic driver/engine updates.

## Opt-in Linux CUDA profile for a 12 GiB Blackwell laptop

Use `node scripts/local-blackwell-profile.mjs plan --engine llama --model EXACT_ALIAS` before launching a local model. This dependency-free bootstrap is separate from the app and does not change its existing providers or install anything. It requires Linux, Node 24+, working `nvidia-smi` telemetry, and a discrete SM 12.0 GPU. It reports conservative launch floors for free VRAM and available host RAM and refuses a second substantial CUDA allocation. No process is stopped to make room.

Two deliberately distinct profiles:

- **llama-server, approved Qwen3.5-4B Q4_K_M GGUF:** 16 parallel 4,096-token slots on a 12 GiB card, one resident weight copy, BF16 K/V cache, all layers on GPU, text-only, reasoning budget zero. The total server context is 65,536; it is **not** a 65,536-token context for one worker. Alternative measured slot tiers: 1, 2, 4, 8, 12, 20, 24. 16 is the default for the tested laptop, not a universal optimum.
- **Basalt, approved Qwen4-35B-A3B NVFP4 pack:** a separate single 8,192-token conversation pilot, INT8 KV, direct PLE I/O from SSD and a 2 GiB reserve for GPU scratch/other work. This may spill experts into host RAM, so the launcher requires at least 20 GiB available RAM. Do not load the two models concurrently. The Basalt compact profile is a conservative candidate based on the engine's documented flags, **not a newly measured speedup**.

```sh
# Plan only; no key/model read, HTTP request or engine launch.
node scripts/local-blackwell-profile.mjs plan --engine llama --model EXACT_ALIAS --gpu 0 --slots 16 --port 8081

# Validate an already-running, authenticated dedicated llama-server without inference.
node scripts/local-blackwell-profile.mjs probe --engine llama --model EXACT_ALIAS --gpu 0 --slots 16 --port 8081 \
  --key-file /absolute/private/api-key

# Only after the preflight is clear, the old engine is stopped by its owner,
# and the selected model and CUDA build have been independently verified:
node scripts/local-blackwell-profile.mjs launch --engine llama --model EXACT_ALIAS --gpu 0 --slots 16 --port 8081 \
  --binary /absolute/approved/llama-server --model-path /absolute/approved/Qwen3.5-4B-Q4_K_M.gguf \
  --key-file /absolute/private/api-key

# Separate Basalt pilot; never while the 4B worker engine is loaded.
node scripts/local-blackwell-profile.mjs plan --engine basalt --model EXACT_ALIAS --port 8080
node scripts/local-blackwell-profile.mjs launch --engine basalt --model EXACT_ALIAS --port 8080 \
  --binary /absolute/approved/basalt --python /absolute/approved/venv/bin/python \
  --model-path /absolute/approved/Qwen4-35B-A3B-NVFP4.basalt --key-file /absolute/private/api-key
```

Set any required CUDA runtime library search path in the launching shell, using the approved engine's instructions. The launcher requires an owned regular key file with no group/world permissions, passes its path rather than its contents to the engine, and binds only to IPv4 loopback. It does not create/download keys, models, CUDA libraries, or binaries. It screens model size/type but does not attest the pack or GGUF's architecture, quantization or hash; verify those independently first. It disables llama context shifting/auto-fit rather than silently reducing the explicitly planned profile. If the server refuses allocation, stop and select a smaller measured tier, never restart another user's process or remove the reserve. Launch preflight is a snapshot, not a cross-process GPU reservation, model-family memory predictor or peak-memory measurement. Run one controlled model at a time and monitor actual host/GPU memory.

### Scope the T3/OpenCode provider

Use the reported endpoint, exact `t3Model` slug and per-slot limits for a **dedicated** local OpenCode 2.7+ provider configuration, following [side-by-side isolation](local-qwen-side-by-side.md). For example, a 16-slot 4B worker provider advertises `limit: { context: 4096, input: 3200, output: 768 }` — never advertise the total 65,536 as one session's context. The 128-token difference is an explicit planning margin, not a tokenizer guarantee; the trusted caller must count the actual rendered prompt including tools, template and output reserve. Split/reject oversize work, don't truncate it. The normal T3 permissions, approval flow, and independently verified worker contract are unchanged.

Test `deferredProxyModel` and `deterministicTitleModel` separately with the exact reported slug to avoid redundant tool schemas and auxiliary title inference. Keep generation metrics unset unless the exact engine/adapter timing event is validated. Set no reasoning on compact mechanical text tasks only; difficult implementation, design and review decisions stay with the capable parent. The probe checks exact advertised model alias, properties and every slot's context/activity using authenticated GET metadata, but it cannot verify the model weights or associate the running server with the selected GPU. Idle slots are a snapshot, not a reservation or permission to dispatch. Serialize shared admission and re-check capacity before dispatch; T3 threads themselves do not enforce global GPU concurrency. Basalt live capacity validation is intentionally not implemented here.

### Initial local canary

A synthetic fixed 24-task batch on a Ryzen AI 9 465, 32 GB-class RAM and RTX 5070 Laptop (12,231 MiB VRAM, SM 12.0), using one Qwen3.5-4B Q4_K_M resident model, measured:

| Slots × context | Elapsed | Tasks/s | Completion tok/s | Exact results |
| --------------- | ------: | ------: | ---------------: | ------------: |
| 4 × 4,096       | 6.088 s |   3.942 |           90.509 |         16/24 |
| 8 × 4,096       | 4.735 s |   5.068 |          116.363 |         16/24 |
| 12 × 4,096      | 5.113 s |   4.693 |          108.732 |         16/24 |
| 16 × 4,096      | 4.707 s |   5.099 |          117.056 |         16/24 |

A second 48-task sweep reached 5.265 tasks/s at 16 slots versus 4.866 at 12, 5.040 at 20 and 5.108 at 24. Exact results were only 28/48 at 16 (29/48 at 12/20/24). Typical before/after GPU allocation snapshots for 16 slots were about 6.9 GiB, and about 8.3 GiB for 24, not measured peak usage. A further 16-way streaming canary had no exact output-schema matches despite valid JSON; constrained grammar with independent shape validation then yielded 16/16 exact on that simple schema fixture. This does not establish semantic correctness on harder tasks. **This is throughput evidence only**: no correctness gain, proof of safe automated edits, Basalt acceleration, or T3 end-to-end latency improvement. The launch floors add conservative headroom to observed allocation, but actual memory, quality and model fit vary. Keep independent verification and re-run matched acceptance before enabling for real tasks.

Smoke tests: `node --test scripts/local-blackwell-profile-smoke.mjs`. The live probe can be tested without interrupting an existing dedicated local server. The foreground launcher is a separate opt-in experiment and still needs a supervised cold-start acceptance run with the selected build and model.

## Compact text-only worker wave (optional, separate from normal T3 sessions)

For an already-authorized, dedicated llama-server profile, `scripts/local-blackwell-batch.mjs` provides an explicit one-wave leaf adapter for mechanical record tasks. It never calls OpenCode's normal coding/session/tool APIs, sends no tools or conversation history, and does not modify files, authorize edits, automatically retry or fall back. A capable parent still owns scope, reasoning-heavy decisions and independent functional/semantic acceptance. There is no change to the app's default behavior.

The parent supplies one shared bounded schema and up to the configured number of independent tasks. An optional bounded `systemPrompt` lets an authorized parent match an existing text-only lane's exact system instructions; it does not add tools, history or any authority. The programmatic wave also offers advisory numeric/status events (start, visible progress, terminal and batch totals) which cannot control inference and never include prompt or candidate text. Use a small set of meaningful fields or closed blocker/evidence labels rather than unrestricted narrative. Example synthetic fixture (the optional expected object is checked independently and is **not** sent to the model):

```json
{
  "schema": {
    "type": "object",
    "properties": { "value": { "type": "string", "enum": ["red", "blue"] } },
    "required": ["value"],
    "additionalProperties": false
  },
  "tasks": [
    {
      "id": "fixture",
      "prompt": "The label is red. Return its exact value.",
      "maxOutputTokens": 32,
      "maxInputTokens": 256,
      "expected": { "value": "red" }
    }
  ]
}
```

Only a deliberately restricted schema subset is supported: exact required object fields with no extras, bounded arrays, bounded strings or finite enums, bounded numbers/integers, and booleans. Unsupported keywords, duplicate keys, excessive complexity/count/bytes, and expected fixtures that violate their own schema are refused. The shared schema supplies a compact, consistent system prefix. Model output is a proposed record only; passing syntax, shape or a synthetic expected value does not prove semantic correctness or permission to act.

```sh
# Default is PREPARE ONLY: metadata, template rendering and tokenization; no generation.
node scripts/local-blackwell-batch.mjs --model EXACT_ALIAS --slots 16 --port 8081 \
  --tasks /absolute/approved/tasks.json --key-file /absolute/private/api-key \
  --lock-file /absolute/shared-batch.lock

# Add --run only in a supervised dedicated idle window, with the same lock path
# used by every cooperating worker dispatcher on that host.
node scripts/local-blackwell-batch.mjs --model EXACT_ALIAS --slots 16 --port 8081 \
  --tasks /absolute/approved/tasks.json --key-file /absolute/private/api-key \
  --lock-file /absolute/shared-batch.lock --run
```

The adapter talks directly to IPv4 loopback, not inherited proxy agents, and never follows redirects. It checks authenticated exact model/slot metadata first, renders each prompt with the local chat template and thinking disabled, and obtains actual token IDs from the local tokenizer. The default per-task input limit remains 3,200, with an explicit output cap at most 768 and 128 reserved context tokens. A parent can set an explicit `maxInputTokens` to tighten the individual task's budget or, for a short-output task, use more of the existing 4,096-token context. The explicit positive integer may not exceed `contextPerSlot - maxOutputTokens - 128` (the profile output cap is used when omitted). No automatic expansion, truncation, estimated count or retry is introduced. Every task must fit its own exact budget before **any** inference occurs. All tasks use the exact counted ID arrays as native `/completion` prompts, not an estimated/rewritten chat request. This follows the [llama.cpp b13837 native server contract](https://github.com/ggml-org/llama.cpp/blob/b13837/tools/server/README.md) and does not assume arbitrary engine compatibility. The renderer/tokenizer calls add CPU-side admission cost. Up to four exact template/tokenization chains proceed independently, without a group barrier; a failed preparation stops new admission and waits already-started metadata work to settle before refusal. Identical well-formed prompt bytes in the same immutable wave (same system prompt, schema, template flags and engine) reuse only their render/tokenize result. Different task IDs, input/output caps and expected fixtures are still checked independently; each has a separate native generation request and copied token array. No inference result, backend KV prefix, normalized text, cross-wave prompt or credential is cached. Native `cache_prompt` remains false. Native receipts must still confirm exact actual prompt count. `preflight.uniquePrompts` and `preflight.reusedPreparations` are numeric preflight-only counts; individual `prepareMs` may refer to the same shared preflight, so do not sum it as wall time. `plan.inputCap` shows the task's explicit or default bound. Oversized work is refused, not truncated. The server's prediction cap can overrun slightly on partial multibyte characters; actual over-budget or truncated output is rejected and accounted, not silently accepted.

After prepare, a second exact idle snapshot admits at most one wave; no queued reuse or retries. Before returning candidates or releasing the cooperative lock, a bounded (6 seconds maximum) authenticated post-wave snapshot verifies the same exact model, context and slot inventory are idle. Busy, changed, unavailable or stalled metadata suppresses every candidate and returns needs_drain_check; known terminal usage remains available. This snapshot is not a physical release attestation. The Linux cooperative flock must be shared by all cooperating clients; it is not a GPU reservation against unrelated clients. The native request uses a parent-owned `json_schema`, but no native grammar compilation/sampler activation is attested by this endpoint. Raw visible text is independently checked for ordered complete SSE, exact model and terminal slot, monotonic native token accounting, normal eos finish, nontruncated output, no duplicate JSON keys, bounded schema and (where provided) exact expected object. In b13837 the partial native SSE can report slot ID -1; that does not supply assignment or physical drain evidence. The actual terminal slot must be in the verified snapshot. A malformed, unknown, timeout or partial result produces `needs_drain_check`; the caller must independently verify relevant physical release before another batch. No automatic retry, fabricated native receipt, global capacity claim, or new permission gate bypass. Both route/slot occupancy and terminal frame are advisory snapshots, not trusted physical-release attestations.

The returned numeric report deliberately distinguishes:

- **Per-request** visible TTFT (client dispatch to first nonempty content), elapsed time, native decode tokens/s and ms if actually supplied, and authoritative generated/prompt token counts.
- **Aggregate native generated tokens/s:** sum of accounted output tokens divided by actual generation-wave wall time, not the sum of native per-request rates. End-to-end aggregate also includes all preparation and verification. Any unknown native usage makes both aggregate rates unavailable.
- **Effective output quality:** shape-valid tasks/s and exact synthetic expected-result tasks/s, each across the entire wall interval; not engineering acceptance or correctness of unverified real-task claims.

No raw text, model responses or credentials are persisted by the adapter. Its stdout contains candidate records and numeric diagnostics for the trusted caller; keep it private. A report-only drain blocker is not a persistent cross-process lease and does not settle the existing bridge/LeafBudget authorities.

### Native canary and verification boundary

On the same approved Qwen3.5-4B CUDA service at 16 slots, a synthetic native single leaf rendered/tokenized to exactly 95 IDs. The first parser attempt refused the unexpected partial slot sentinel and the associated task was confirmed released. In the second explicit canary, the native engine streamed the expected object, then reported actual slot 1, 95 evaluated prompt tokens, 7 generated tokens, eos and no truncation. Its native per-request decode rate was 55.71 tokens/s (107.694ms); observed request time was about 358ms including prefill/HTTP and full-stream consumption. The parser initially rejected the partial slot sentinel, was adjusted to accept -1 only on partial frames, and successfully replayed the **exact captured native wire** offline with the expected-value and actual-count gates. The corrected parser subsequently ran as part of one supervised matched four-worker live test below; no authenticated physical-drain attestation is claimed.

### Matched four-worker native vs chat canary

On the same dedicated Qwen3.5-4B CUDA model, run one four-worker wave in each lane sequentially (existing authenticated chat dispatcher first, native wave second). Both used the same parent-owned facts, exact schema and system/user text, 96-token request caps and 214 actual input tokens per task; both produced the same 125 aggregate completion tokens and four exact expected records. The native lane reported four distinct terminal slot IDs, full native usage coverage and no unknown result. All 16 configured slots were reported idle before/between/after the waves.

| Metric                                           | Existing chat | Native exact-token leaf |
| ------------------------------------------------ | ------------: | ----------------------: |
| External wall (including preparation and launch) |       2.019 s |                 1.767 s |
| Generation aggregate output tokens/s             |         65.50 |                   77.76 |
| Preflight-inclusive internal output tokens/s     |         65.10 |                   76.99 |
| Median native per-request decode tokens/s        |         19.43 |                   25.08 |
| Median first visible token latency               |       0.341 s |                 0.395 s |
| Independently exact synthetic expected records   |           4/4 |                     4/4 |

This pilot preceded the newly added automatic in-lock post-wave check; the external benchmark independently verified all slots before/between/after. Its new check overhead is not measured. This single ordered fixture observed lower total wall time for native, despite slower TTFT; it does not isolate cache/order or establish a universal throughput or model-quality improvement. Keep the normal chat lane as default until repeated matched accepted-task tests justify changing it. The optional native lane still has no automatic fallback or retries.

For comparison, a separate synthetic 16-way constrained record-label workload via the existing chat dispatcher achieved 459.69 aggregate output tok/s and 38.79 median native per-request decode tok/s, with 16/16 exact schema fixture matches. Those metrics describe two different rates on that workload and cannot be treated as one agent's decode speed or attributed to this adapter. Compare matched end-to-end accepted task counts and p95 request latency with independently checked real tasks before increasing concurrency; 8 slots may be preferable for latency-sensitive work.

Low-memory verification: `node --test --test-concurrency=1 scripts/local-blackwell-batch-smoke.mjs scripts/local-blackwell-profile-smoke.mjs`. Synthetic direct-socket, grammar-request, exact-token, schema/duplicate, monotonic terminal, timeout and lock tests do not start a real model.
