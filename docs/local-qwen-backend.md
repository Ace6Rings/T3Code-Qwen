# Swift / PolyStrata RDNA2 pilot

Inherits the identical generic `main` harness. Use the exact verified local provider/model alias, resident Swift/PolyStrata engine, and recorded backend profile. OpenCode 2.7+ must connect only to the approved local loopback endpoint. Neither the branch nor settings choose a model or quant automatically.

Shared first: validate deferred MCP and deterministic title separately with the same controlled coding tasks and approvals as the other backend. See [side-by-side instructions](local-qwen-side-by-side.md).

Native metrics are optional: use the existing local generation metrics plugin only with a confirmed PolyStrata-compatible backend exposing final SSE `timings.predicted_per_second` and `predicted_ms`, and exact `providerID`, `modelID`, `endpoint` (`http://127.0.0.1:PORT/v1/chat/completions`). Set `generationMetricsModel` to that exact slug. This is the last completed decoder step, not live instantaneous throughput. Missing timing stays unavailable. Use numeric runtime output only when enabled deliberately; no extra inference/remote call. Test actual native rate against the engine's monitor and distinguish prefill, TTFT, API token count, accepted engine decode, full-task elapsed.

Only after shared acceptance compare backend flags one at a time with frozen model/quant/context and memory floor. No embedded host path, model weights, secrets, or automatic driver/engine changes.
