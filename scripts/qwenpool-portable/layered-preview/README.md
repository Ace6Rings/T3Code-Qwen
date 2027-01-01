# T3 layered workflow: offline contract preview

This source-only module is a small deterministic design companion for the existing T3 `local-ai-orchestrator`, `qwen-worker`, `qwenpool-orchestrator`, and `parent-context-budget` skills. Inspired by the existing QwenPool in-memory role workflow trial; no code imported from QwenPool. It deliberately contains **no model API, transport, credentials, process/file execution, network discovery, provider selection that initiates calls, agent launch, or edit application**. Do not install as an executable T3 tool or enable automatic dispatch. It does not establish real backend identity, physical resource leases, host consent, quota, or acceptance authenticity.

## Workflow model

- The global parent fixes each feature's input, output, and independently owned checks, including at least one parent check per feature. Freeze by canonical SHA-256, including acceptance fixture hash. Acceptance fixture bodies/answers remain with their owner.
- In two-layer local mode, the parent prepares bounded leaf contracts. No manager role and no cloud candidate. In three-layer hybrid mode, the manager independently defines its feature implementation, proposes bounded leaves and orders dependencies. The top parent inspects/approves that proposal; does not have to specify its implementation.
- The module accepts **only an explicitly reviewed list of bounded leaf records**; task IDs and artifact IDs are logical labels, not local paths, commands or tools. Duplicate output ownership, invalid/cyclic dependencies and recursive leaf delegation are rejected. A higher-level plan requiring ambiguous behavior must stay blocked, rather than interpreting model text as actions.
- Eligible provider preview uses caller-supplied capability, approval, residency, budget and availability observations. It is **not admission**; local preference gives a stable ordering but every candidate still requires a manual decision. No cloud alternative is attempted automatically.
- For the known Swift local lane only, `swiftPacket` builds the same one-user-message form as the separately reviewed caller: model `qwenpool/swift-iq3`, output at most 192 tokens, conservative input units `48 + UTF8 bytes` at most 4096, context no larger than 65536, one active call. The 4096 byte-derived count is a conservative local admission rule, not a model tokenizer measurement. The one-active rule must be enforced atomically by the real coordinator; this preview merely excludes busy observed candidates. No recommendation to raise limits.
- Leaf returns a candidate artifact hash or blocked/uncertain receipt, not approval. Managers run independent checks on their feature; global parent performs final independent acceptance and integration checks. Check receipt binds fixture SHA and exact ordered candidate set hash. Receipt evidence is caller-supplied, not signed proof. A missing, failed, uncertain, stale or unbound receipt means not-ready. Even review-ready requires human/parent review, authorization and verification; never merge automatically.

## Intended future T3 integration boundary

Use at the feature-contract screen as an offline validation/preview, after the user intentionally chooses local-two or hybrid-three. Keep all real execution in the existing authorized T3/QwenPool UI; do not add a network adapter or tools to this module. Validate proprietor-level inputs before constructing objects; serialize only the needed compact task/contract data to approved models, never API keys, access tokens, hidden test answers or unrelated code. Existing project consent, provider choice, actual model availability and scope should be checked immediately before any separately approved dispatch. Unknown transport completion means inspect the native receipt and retain the hold; no replay. Do not automatically enable the currently unqualified Swift model or infer production readiness from this fixture.

## Running

Node 20+; no dependencies. `node --test layered-workflow.test.mjs`. Tests use fabricated metadata, in-memory receipts only. No actual model calls; no speed or quality claim for a live workflow.

## Public API sketch

`validateContract({mode,features,checks})`: feature fields `id,input,output,acceptance` (acceptance IDs); check fields `id,feature,owner,fixtureHash`. IDs restricted to short ASCII labels, fixture hashes lowercase SHA-256. Returns deep-frozen contract and hash.

`validateLeafProposal(contract, leaves)`: exact fields `id,feature,owner,objective,artifact,dependsOn,inputUnits,outputTokens`; returns topologically ordered tasks, contract hash and plan hash. Call only after explicit parent/manager review. Never treats outputs as commands.

`candidatePreview({role,mode,inventory,inputUnits,outputTokens})`: inventory fields `id,model,local,role,qualified,available,approved,inputUnits,outputTokens,active`; returns advisory candidates marked manualConsentRequired.

`swiftPacket(message,maxTokens,context)`: creates bounded payload data, does not send.

`candidateSetFingerprint(plan,feature,leafReceipts)`: calculate exact set hash for a verifier's check receipt.

`assessEvidence(contract,plan,{leafReceipts,checkReceipts})`: leaf receipts contain `id,status,artifactHash,planHash` (artifact hash only for candidate); check receipts contain `id,owner,fixtureHash,candidateSetHash,status`. Returns not-ready with reason list or review-ready (still requires manual review). Never authorizes actions.

## Mock-only bridge to the reviewed caller's input interface

`previewApprovedLeaf(contract,plan,{planHash,taskId,consent:true},context)` returns `{leafPacket,body,measuredInputUnits}`. It maps the reviewed logical artifact and feature contract into the v1 packet schema used by the daily caller v0.1.3 pure `plan(packet,config,estimateOnly)` function; source SHA-256 inspected: `814770c13f403b1ade741c3899d107fa14520159526b964bce9fc497b5bfe828`. The exact message framing is reproduced from that helper's public input format. Base is the approved **plan hash**, not a source revision or claim of a Git checkout. Input estimate applies to the full framed message; insufficient estimate/context and output exceeding 192 fail closed. The scope is a logical ID only. No hidden acceptance answers or tool calls.

The example intentionally accepts only dependency-free leaves. A later real implementation must separately verify dependencies and authorization. `mockCaller(contract,plan,approval,context,fixture)` accepts a data-only fixture with taskId/status/artifactHash and returns simulated candidate/blocked/uncertain receipt. No callable transport injection, credentials, environment reads, API keys, actual helper invocation, network or execution. The generated packet is for manual review only. Do not auto-run the helper, enable a transport or claim a live completion. The real application's current owner admission and single-slot restrictions remain independently enforced.

Run all tests using `node --test *.test.mjs` (13 deterministic fixture cases). For an offline package, extract into a standalone directory and use `npm test`; no dependency downloads or installation necessary.
