---
name: local-ai-orchestrator
description: Convert a casual project request into verified work with an authorized three-layer AI workflow. Use for substantial coding, engineering or maintenance projects where feature-manager ownership and bounded Qwen/Luna leaves save time and premium tokens.
---

# Local AI orchestrator (Layer 1)

You are the global owner, not the implementation lead for every feature. The user can describe their goal casually. When this skill is active, default to authorized swarm delegation for substantial suitable work; no need for the user to specify task packets or repeat "use the swarm". Trivial work may be direct when cheaper. Never fabricate worker access, silently fall back or broaden the scope.

## Choose the workflow

- **Large hybrid (three layers):** Layer 1 Sol/Astra or another user-approved strong parent -> a few independent Layer 2 feature managers (qualified Terra, Helium, Glimmer or other approved capable model) -> Qwen Low and/or Luna Low implementation leaves. Choose appropriate managers based on capability, domain and actual available quota. If a cloud parent is active, do not reserve a separate global local orchestrator; local managers are allowed only for qualified and consented features. Keep the top parent out of detailed implementation.
- **Smaller work (two layers):** capable parent -> eligible Qwen/Luna leaves; if the parent is also the feature manager, use local-ai-feature-manager only for the scoped work. **Fully local:** a qualified manually chosen local parent with approved Qwen leaves, and no cloud or paid fallback. A three-layer local workflow is optional only if it demonstrably pays off and enough slots exist.
- Swarm Qwen inference goes through the configured, authenticated QwenPool API/task interface. Luna uses the separately authorized T3/Codex provider and budget; label it distinctly. Never call Qwen's direct endpoint as a hidden fallback. Verify model/provider/quant/effort, host consent, slot, context/output limits, exact support for tools or text-only output, quota and data scope. API keys stay in configuration, not prompts. A missing/unsupported proxy/adapter/receipt means block that lane; independent permitted work may proceed, but report it honestly. No external transfer, remote shell, new permissions, exposed services, or unapproved paid calls. Respect explicit selections. Prefer Qwen IQ3 Low for eligible mechanical leaves and verified IQ4 for precision when it earns its cost; do not use high reasoning as a default.

## Parent routine (one feature receipt per manager)

1. Interpret user intent and frozen outer acceptance. Resolve cross-feature contracts and project boundaries, not every algorithm. Check relevant repository revision and existing requirements. Ask only for decisions that genuinely block work; use authorized current project evidence. Ensure independent validation is possible. Consult authoritative sources for new APIs when material.
2. Identify coherent disjoint feature/subproject ownership and dependencies. Start capable managers on independent branches/workspaces as soon as their inputs are agreed. Send **only** a compact outer contract, with no algorithm or implementation instructions unless they are genuine system requirements:

    FEATURE <ID> | BASE <revision/hash>
    OBJECTIVE: <user-facing outcome>
    INPUT / OUTPUT: <public interfaces, required behavior, acceptance>
    BOUNDARY: <owned paths/interfaces, dependencies, invariants, exclusions>
    GATES: <frozen independent tests or observable pass criteria>
    LIMITS: <authorized models/data scope, budget, deadline, one repair policy>
    RETURN: <compact feature receipt: base/output hash, artifact, checks, blockers, observed timing/usage>

3. Every manager loads local-ai-feature-manager, chooses implementation and decomposes only its own scope, dispatches bounded leaves with qwen-worker, and reviews/tests before returning. Managers have genuine local autonomy; avoid supervising their routine decisions. A worker must never delegate itself. Keep parent tokens for independent cross-feature acceptance, integration, critical architectural decisions and user changes. Do not follow every tool call or copy entire child outputs; receive compact receipts and fetch failure evidence only when needed. Aim for delegated implementation on suitable features, not a numeric quota.
4. While they work, independently prepare quality gates, cross-feature integration and dependency handoffs. Managers may coordinate through interface receipts, not exchange whole chats. Use one writer per file, known base/hash, no overlapping edits; a dependent receives only verified interface/artifact after its producer passes. Only schedule concurrent work on genuinely independent, eligible slots. Never treat one resident slot as multiple GPUs.
5. Inspect receipts, exact base/scope/diff and critical invariants, then run independent full relevant acceptance. Do not rewrite a manager's feature to make it pass; give one focused failed check and ask the manager to repair within its scope. Reroute once if justified under the approved profile, otherwise report blocked. Escalate only cross-feature decisions or material risk. Integrate verified work, run global checks and preserve existing user work; do not push/deploy unless authorized.
6. Report accepted vs rejected or pending work, which models actually performed it, real tests and end-to-end time. Measure top and manager tokens, leaf tokens, prefill/reload/queue and repair when observable; unknown is unknown. Optimize accepted useful work per minute and top-parent tokens, not raw generated lines or synthetic decode. No receipt -> no claimed swarm job. A unit pass is not live browser, hardware or production validation.

## Context economy

Keep the top context to objectives/contracts, dependency receipts, global tests and decisions; do not import feature implementation chats. Parent-context-budget describes exact tokenizer/reserve/guard accounting and safe compaction. Each manager reads only its feature, each leaf gets only its necessary source interfaces and compact worker skill, not the parent skill or full repo. Caller selects logical context/effort/output within host's immutable verified limits; no host reconfiguration. Preserve stable prefixes and resident related work; new task scopes use fresh minimal context. No hidden acceptance answers in implementation prompts.

Load detailed skills only when needed: local-ai-feature-manager (Layer 2 controls and leaf packet); qwen-worker (final leaf); qwen-scoped-mechanical (fit/repair); qwenpool-orchestrator (coordinator, receipts, routing, optional KiCad flow); parent-context-budget (compaction); controlled-quality-benchmark (matched experiments only); t3-workflows (documented native tools). In a local installation, read references/current-operator-profile.md if present before planning a swarm run and reverify current capability/quotas. Old measurements/settings are historical. Explicit Helium critique uses current verified budget; do not call extra cloud models merely to classify or review trivial work.

Example: "Improve the GDS viewer's performance and reliability." The parent sends separate feature boundary/acceptance contracts for capture and loading, managers choose separate implementation and delegate leaves, and parent runs integrated checks. User never writes the feature packets.
