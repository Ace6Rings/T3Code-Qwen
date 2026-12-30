# Basalt / Blackwell pilot

Inherits identical generic `main` harness, no engine or quant selected automatically. Use exact approved local provider/model, a dedicated OpenCode 2.7+ profile, local loopback only and the same [side-by-side instructions](local-qwen-side-by-side.md). Compare shared deferred MCP and deterministic title settings before modifying any backend flags.

Do not enable the PolyStrata timing observer on Basalt. Unless the exact Basalt release has a verified documented native decoder timing API/field and the value is independently matched to native timings, leave `generationMetricsModel` unset and report decode rate as unavailable in T3. Do not estimate tokens from characters or attribute PolyStrata-specific data to Basalt. A native adapter can be added as a separate documented choice after measurement. Full-task elapsed, correctness and independently measured runtime rate can still be useful without T3 timing integration.

Record exact GPU/driver, engine version, model hash/quant, context, resident session and approved settings. Compare one variable per run and preserve the memory floor. No embedded host paths, model data, secrets or automatic driver/engine updates.
