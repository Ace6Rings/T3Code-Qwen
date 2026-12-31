---
name: parent-context-budget
description: Budget and compact parent context within an existing resident session using deterministic task metadata, pinned constraints, scoped skill activation, exact token accounting and durable checkpoints. Use for sustained direct chat or orchestration when context, prefill or tool injection threatens speed or correctness.
---

# Parent context budget

Keep the model resident. Use smaller logical input envelopes within its verified slot (e.g., 64K), not reloads or runtime reconfiguration. If this skill's current identity/version/hash is already loaded, do not activate it again.

## Assemble

- **Mandatory:** exact active user objective/constraints, pinned continuity, task/interface/acceptance contract, safety/authorization, required instructions/tool schemas, essential source anchors and dependency closure. No optional content may displace these.
- **On demand:** keep a bounded authorized map of short descriptions, identity/version/hash, scope and capability metadata for skills/tools/references. Match trusted task/host-capability tags or tiny fixed local rules only. No AI routing calls, remote classifier or disclosure merely to classify. Load the needed qualified skill body or explicit reference and dependencies; core is pinned, disabled/unapproved entries excluded. Installation/activation grants no permissions. Dedupe exact identity/version/hash; re-read changed/needed versions only. Retrieve approved excerpts, not entire repos. Never execute unreviewed marketplace skills.
- **Optional:** deterministic relevance ranking/tie-break; admit map/excerpts only if remaining budget permits. Exclude stale/unknown counts, duplicates and irrelevant output; record omissions and retrieval references. Keep hidden oracle answers out of leaf prompts.

## Calculate

Use the trusted actual tokenizer for the selected model/template. Include all serialized system, tools, anchors, messages and closure; re-tokenize the final rendered whole prompt; bind its count/hash to selected chunks and current template. Let T be the logical tier <= verified resident slot/model/harness capacity, R positive completion reserve, G=max(256,ceil(0.02*T)). Require input <= T-R-G and provider input cap. Estimates are marked planning aids, never proof of fit. Missing actual mandatory count => NEEDS_CONTEXT: obtain count, split or ask. Unknown optional count => exclude and record.

Pick the smallest tier fitting mandatory closure. A higher-value optional item may expand a peer envelope to 16K or daily parent to 32K (preferences, not caps); required content may need larger verified resident tiers. Never override explicit model/effort/tier; unavailable explicit choice asks/splits, no automatic switch or restart. Stale capacity or unavailable slot => wait/block. Cache reuse credit is advisory only: require fresh matching tenant/project/host/model/runtime/template/session namespace and serialized stable-prefix SHA. Stale prefill/cache measurements remove credit, not eligibility; stale required capability/identity blocks. Never discount token budget.

## Compact safely

Direct chat: retain the resident session and an authorized durable ledger: exact objective/constraints, current contract/revision, accepted decisions and artifact hashes, source anchors and permissions, unresolved facts/dependency/receipt IDs, omissions and retrieval references, checkpoint hash/ancestry. Compact at a safe boundary before the next required packet overflows. Preserve exact mandatory wording where needed; verify against prior pinned facts before removing stale transcript/tool output. Rehydrate only scoped authorized records. If it still cannot fit, split/ask; no silent truncation or invented state. Fresh peer leaves receive their exact packet and necessary references, not parent history; a single resident slot is sequential. Return compact receipts.

Measure input/prefill/repair, gates and accepted completion time before promoting a policy. Smaller envelopes or cache reuse are not guaranteed gains. This skill changes no runtime, permissions, provider, paid usage or data sharing.

## Sources (design inspiration)

- [LobeHub skill role implementation](https://github.com/lobehub/lobehub/blob/canary/packages/builtin-tool-skills/src/systemRole.ts): avoid repeated activation of supplied content, load explicit references on demand.
- [LobeHub connectors](https://github.com/lobehub/lobehub/blob/canary/docs/usage/agent/connectors.mdx): core/default, on-demand and excluded capabilities, separate activation and authorization.
- [Agent Skills specification](https://agentskills.io/specification): progressive metadata, instruction and resource loading.

Independently adapted; no LobeHub or marketplace tools are installed or executed.

For cross-host qualification only, read [portable host calibration](references/CALIBRATION.md) on demand; it is not a live routing grant.
