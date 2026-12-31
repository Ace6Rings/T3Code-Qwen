# Optional agent orchestration skills

These review-only skills are standalone Agent Skills packages, intended for optional discovery. They do not enable a scheduler, context allocator, routing implementation, peer host access, paid service, or automatic installation. Select explicitly where supported; do not load unrelated skills.

- `qwenpool-orchestrator/SKILL.md`: deterministic routing, scope, resident-worker scheduling, local and hybrid deployment profiles, bounded delegated work, independent acceptance and compact receipts.
- `parent-context-budget/SKILL.md`: metadata-first on-demand skill/context loading, mandatory context and current-user-state preservation, exact final prompt accounting, resident-session logical tiers and durable compaction checkpoints. Optional companion for sustained direct chat or context-sensitive orchestration.

- `parent-feedback-gate/SKILL.md`: optional Blood-inspired affected-check and compact diagnostic repair workflow. Parent-only and independent-runner controlled; not a compiler driver or native Blood installation. No worker sees it by default.

## Verification and limitations

The original two orchestration skill files passed the skill format validator; the optional feedback helper has focused Python tests. Their design draws from controlled synthetic policy checks and scoped implementation experiments; no runtime integration or live feature is included or implied by this documentation. Raw generation throughput alone is not evidence of accepted-work productivity. Require frozen independent quality gates, first-pass acceptance, actual total elapsed time including repair and resource contention, and measured task-specific eligibility before enabling routing or context changes. A single resident model slot does not provide true parallel execution. Preserve the actual latest user instruction and explicit model/effort selections; an ambiguous or unavailable choice must not silently change or discard them. Authorization, trusted tokenizer/capacity attestation, price/quota enforcement, cooperative leases and dispatch revalidation are responsibilities of the runtime integration.

## Credits and sources

Independent adaptation of documented patterns, not imported code or marketplace skills:

- [Agent Skills specification](https://agentskills.io/specification) — progressive metadata, instruction and reference disclosure.
- [LobeHub skill role implementation](https://github.com/lobehub/lobehub/blob/canary/packages/builtin-tool-skills/src/systemRole.ts) and [connector documentation](https://github.com/lobehub/lobehub/blob/canary/docs/usage/agent/connectors.mdx) — avoid duplicate activation, load needed references, distinguish pinned/on-demand/disabled capabilities from authorization.
- [OpenCode agents](https://opencode.ai/docs/agents/) and [model configuration](https://opencode.ai/docs/models/) — explicit model identities and constrained task interfaces.
- [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) — residency, cache and queue behavior.
- [RouteLLM, ICLR 2025](https://proceedings.iclr.cc/paper_files/paper/2025/hash/5503a7c69d48a2f86fc00b3dc09de686-Abstract-Conference.html) — quality/cost calibration as inspiration, not assumed quantization superiority.
- [Claude advisor tool documentation](https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool) — scoped advice as a design pattern.

The application-level router described here is deterministic and does not use an extra model call for routing. Other configurations, repositories, application source and runtime behavior are intentionally untouched by this documentation package.

## Optional evidence references

- [Portable host calibration](parent-context-budget/references/CALIBRATION.md), with an illustrative metrics schema and fictional example.
- [Bounded worker autonomy](qwenpool-orchestrator/references/WORKER_AUTONOMY.md), including parent-owned independent checks and complete workflow cost accounting.

Load these references only for relevant evaluation work; no live routing, telemetry or runtime changes are enabled.

- [Worker delivery formats](qwenpool-orchestrator/references/DELIVERY_FORMATS.md): optional format selection, bounded deterministic recovery, and independent acceptance.
