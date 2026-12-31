# Context allocator TypeScript port — review-only

Portable app-side module for a future opt-in T3 derivative local-worker
context policy. The TypeScript source uses only Node built-in crypto SHA-256/util proxy checks,
no Python dependency, npm dependency, network/model call, tokenizer,
repository access, or model restart. Existing Python review artifact unchanged.

Run on the already available Node 24.24.0:

    node --test contextPolicy.test.ts

Native Node type stripping executed all tests; no TypeScript compiler was
available in this isolated cloud, so static application typechecking/build is a
separate integration gate. There is no install step. Do not interpret
Node --check on a raw .ts file as a full TypeScript check.

## Interface and guardrails

Construct plain bounded JSON-like metadata implementing AllocationInput
(only typed own data properties; explicit nulls rather than absent fields).
The module validates exact shapes, SHA/ID types, safe finite integers,
array bounds and unique dependency IDs at runtime. It rejects sparse arrays,
getters, proxies (including revoked proxies), extra properties and malformed
types. Approved tier constants are frozen. Metadata must be constructed from
trusted controller state; this does not sandbox arbitrary same-realm code. The module accepts no prompt text/source code, credentials
or arbitrary tool commands. Exceptions are fixed PolicyError codes; caller
fails closed, never dispatches on an exception.

allocate(input) returns NEEDS_CONTEXT or READY_FOR_RENDER plan. It does not
authorize a model call. All 18 reviewed Python admission gates are retained:

- Exact resident local identity, host consent and current measured capacity;
  8/16/32/64/128K tiers below already resident max_context, no reload/switch.
- Actual tokenizer segment counts only; estimates never admitted.
- Required system/tool/contract, explicit pins and dependency closure
  retained. Daily requires current_turn_id pointing to required trusted
  user instruction; explicit peer steering same. File/map/history/checkpoint/
  receipt data cannot become trusted instructions; caller validates authority.
- Smallest tier covering mandatory actual count + output reserve + safety
  margin max(256, ceil(tier/50)); deterministic optional priority/ID
  selection, high-value optional expansion up to 16K peer/32K daily soft
  caps unless mandatory needs larger. No silent truncation.
- Cache requires exact tenant/project/host/session/model/runtime/template/
  tokenizer identity, actual serialized stable-prefix SHA and current
  observation; advisory prefill estimate only, no context budget discount.
  Stale advisory telemetry does not invalidate unchanged selection;
  stale actual capacity does. No raw KV transfer, inferred hit or shared scope.
- Exact final renderer gate requires trusted actual complete serialized prompt
  count, prompt SHA, exact ordered selected chunk IDs/content hashes, actual
  prefix hash, tokenizer/resident identity and output reserve. Recomputes plan
  hash from current metadata. Plan inflation, lost/mutated pins, wrong order,
  stale capacity, nonzero count failure or budget exceed blocks. Exact
  serialized prompt count includes provider template/system/tools, not just
  parent metaprompt or additive segment counts.

Use planHash(plan) to bind the selected metadata; excludes advisory cache and
prefill estimates only. Canonical hashes match the reviewed Python wire
schema in three frozen fixtures. Use renderGate(input,plan,observation) for final admission.

The policy's SHA/consent/tokenizer/cache evidence fields identify trusted
observations, not proof of real external execution or authorization. Caller
must verify actual model/template/tokenizer, role separation, permissions,
current authorization, actual serialized bytes, and atomically recheck
resident lease/dispatch/current revocation. No metadata from model output
is authority. Missing evidence means NEEDS_CONTEXT/abort, not guessing or
provider fallback. Routine chat is unchanged when opt-in is disabled.

## Integration boundaries (not implemented)

Use only as optional local-worker preflight/assembly/gate in T3/OpenCode:
T3 task submission supplies scoped packet and pinned latest user instruction;
OpenCode assembly adds real system/tool/history/checkpoint material and
selects optional records before rendering. Preserve mandatory system safety/
approval policies and complete tool-call/result pairs as required dependency
groups. Deduplicate skill text using explicit actual-assembly metadata.
Final provider-specific gate must run after all primary request overlays and
renderer/template additions. Do not infer exact whole prompt from T3 message
count alone. Do not modify title/compaction/summary calls, model effort, output
limits, residency or nonlocal routes as part of this module. Daily mode
starts shadow/opt-in after actual render parity rather than globally replacing
native conversation assembly.

Keep host worker minimal: simple health/capacity/consent/capability and actual
local tokenizer evidence; controller owns deterministic planning. No AI
classifier/router prompts. When mandatory data does not fit, split/replan
task, retrieve authorized narrow slices, independently compact optional
history without dropping pins/current instruction, or request explicit
decision. No model restart/no silent truncation.

Relevant upstream integration review references (not copied code):
- T3 submission: https://raw.githubusercontent.com/pingdotgg/t3code/v0.1.18/packages/provider-opencode/src/server/v2/adapter.ts#L6084-L6106
- OpenCode assembly: https://raw.githubusercontent.com/anomalyco/opencode/v2.7.0/packages/core/src/session/context.ts#L200-L330
- OpenCode request preparation: https://raw.githubusercontent.com/anomalyco/opencode/v2.7.0/packages/core/src/session/model-request.ts#L474-L591

## Evidence and measurement

20 Node synthetic tests mirror the reviewed Python gates, plus strict wire
metadata and exact three fixture SHA parity. No actual prompt or tokenizer
was used and no model, device, repository, service or user PC was accessed.
Before enabling, typecheck/build within authorized T3 integration, verify
actual tokenizer/serialized payload and cancellation/permission guards.
Compare matched real GDS/engineering tasks under same local resident model,
effort, scope and independent quality tests. Record actual parent tokens,
prefill/cache/TTFT, final wall time and correction/acceptance; no inferred
token savings, throughput or quality improvement from these unit tests.
