# Basalt / Blackwell pilot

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
