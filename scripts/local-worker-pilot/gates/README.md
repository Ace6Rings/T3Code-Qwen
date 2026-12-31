# Frozen GateRecipe registry — optional caller-side TypeScript prototype

Purpose: parent specifies observable independent requirements, not writes the
implementation or reauthors the entire test suite. Trusted controller
registers compact reusable gate recipes once, then picks exact pinned recipe
IDs for bounded Qwen tasks. Node 24 built-ins crypto/util only, no Python
runtime, dependencies, install, model, shell/process invocation, network,
user filesystem or host changes. This is a compiler/checker of typed
metadata and independently observed results, **not a runner or sandbox**.

Run the synthetic tests on Node 24:

    node --test gateRecipes.test.ts

Node 24.24 native TypeScript execution tested; app static typecheck/build
still required (tsc unavailable in this isolated cloud).

## Flow

1. Trusted parent/controller independently defines or reuses frozen known
   fixture/test suites, expected test names, baseline status (pass for
   regressions, fail for newly demonstrated bug), runner identity/version SHA,
   optional property seed/exact positive iteration budget, and time/output
   ceilings. Scope-manifest gate and at least one frozen test suite are
   required. Existing syntax gate is optional if appropriate. Parent chooses
   API/boundaries/known values/errors from requirements; no need to implement
   the algorithm or regenerate tests per task. Use small reusable recipes
   from existing project suites, known fixtures or verified specification.
2. GateRegistry validates strict data-only descriptors and snapshots
   immutable known recipe metadata. refs() exposes only IDs and recipe SHA;
   selectionHash(sorted refs) freezes the task-specific required recipe
   manifest in Binding before dispatch. Unknown/modified/omitted selected
   gate, fixture digest mismatch, duplicate paths/IDs, arbitrary operation,
   injected command/extra property, missing scope/test suite reject.
3. compile("baseline", refs, binding, observedFixtures, null) produces
   immutable GatePlan with exact baseline artifact/manifest, task generation,
   clone ID, root approval, runner policy, fixture manifest, expected cases
   and runner/outcome constraints. Baseline artifact SHA equals base SHA;
   manifest equals baseline manifest. Outcome expected fail means genuine
   assertion failure with process exit 1 if any fail (for these predefined
   compatible runner recipes); other baseline tests must pass. Infrastructure
   failures, missing/skipped tests and false positives do not establish a
   baseline. Baseline first-pass acceptance proves only this selected gate
   manifest under trusted independent runner, not correctness of all code.
4. Real caller independently runs the frozen gates using a separately
   approved, restricted runner, then verify(plan, actualOutcomes). Exact
   plan/recipe/artifact/manifest/fixture/runner identity, nonempty expected
   case IDs, exact statuses, exit, time and output bounds required. A
   skipped/error/timeout or wrong property iteration count fails. No log
   parsing by this module; no success based solely on exit zero or a model's
   self-report.
5. compile("candidate", same refs, binding, observedFixtures, accepted
   baseline receipt) requires the actual same registry's accepted baseline,
   same task generation, clone, base/base-manifest, runner policy and frozen
   recipe set. Candidate actual artifact SHA and full manifest SHA must
   both differ from base; no-op verification uses a separate workflow,
   not claimed as successful repair. Candidate all expected checks pass,
   exit zero, no skips. A distinct explicitly reviewed candidate can be
   retried under existing orchestrator policy; never auto-retry or spend.
6. verify emits compact receipt with exact stage/plan/task/gen/clone/
   artifact/manifest/approval/outcome SHA, actual matched/required case count,
   failure tuples (recipe ID, case ID, status/limit), and full receipt SHA.
   It does not repeat source, raw logs, or test code. Parent wakes only for
   meaningful failure/acceptance/approval/deadline. Accepted artifact can be
   integrated only through existing trusted caller scope/CAS/approval gate.

Exact repeated compile before verification returns the same immutable plan
object; verified plan reissue/verify rejects in this registry lifetime.
Cap 128 issued plans, 64 known recipes, 16 selected gates, 256 total cases,
bounded fixture lists/time/output. Never evict prior plan then reopen replay.
Root must maintain real durable unique task generations, exact execution
leases, accepted baseline ledger, user/host policy, and grant revocation
across process restart; this in-memory prototype intentionally does not
resume/replay old authorization. SHA evidence is a trusted caller assertion,
not authentication or proof of independently executed tests.

## Interop and actual tool boundary

Prior caller adapter performs a single reviewed exact response/patch, binds
approval/candidate/manifest/runner identities and creates fixed node check
plans; this registry adds reusable known gate selection, exact named test
IDs, baseline semantics, property iteration counts and compact aggregation.
Use root stable task generation for baseline/candidate; link the prior
per-response Session approval/candidate receipt SHA in the candidate Binding.
Root validates actual scoped clone bytes and freezes test files outside
worker write authority. The same actual approved clone identity is expected
through baseline and candidate or root must construct a new task.

Operations are enum identifiers (scope-manifest, node-syntax, node-tests,
python-unittest, seeded-property), not commands or script snippets. External
trusted adapter maps known runner_id + runner_sha + operation to **fixed**
existing argv with shell=False and bounded time/output/test count, sterile
isolated environment, no network/ambient secrets, kill/drain on timeout.
Node syntax only parses; running test suite executes candidate code, requiring
genuine restricted runner and existing approval. For pure-function probes
prefer trusted oracle process separate from candidate, passing bounded
data through IPC so candidate cannot alter the oracle. Read actual full
manifest independently before/after execution. Real sandbox, execution
approval, role isolation, test count, result provenance, and live runner
selection are caller responsibilities. No such runner or OpenCode plugin
is implemented here.

Example parent recipe choice for GDS parser: known valid header/length fixture
passes baseline, truncation and malformed length assertion fail baseline and
must pass candidate, full scope remains exact. Parent defines these expected
observable facts, not parser algorithm. Combine known cases and boundary
invariants; roundtrip alone is weak (same bug in both functions). If a
seeded property is selected, each case requires exact configured positive
iteration count, not merely property runner exit zero. No dependencies
installed; only use actual existing runner libraries if separately verified.

OpenCode V2 documented optional hook boundary: use narrow tool/recipe wrapper
with ctx.permission.assert (session/agent/action/resource/context), preserve
existing asks/denies, never auto-answer or broaden permissions. Tool execute.after
can observe events but is not independent proof; trusted verifier ledger owns
receipt. Existing custom agent permissions may not be a subset of parent's;
configure explicit worker scope and external directories/policies. Native
steps cap resets on new input, not a durable token/time cap. Do not change
installed T3/OpenCode without separate tested integration.

## Credits and measurement

- SWE-bench evaluation and fail/pass pair grading:
  https://github.com/SWE-bench/SWE-bench/blob/main/docs/guides/evaluation.md
  https://github.com/SWE-bench/SWE-bench/blob/main/swebench/harness/grading.py
  (stricter exact expected IDs/no skipped cases in this pilot).
- Node 24 structured test events:
  https://nodejs.org/download/docs/latest-v24.x/api/test.html
- Python standard unittest: https://docs.python.org/3/library/unittest.html
- Property generation/seed: https://fast-check.dev/docs/introduction/what-is-property-based-testing/
  https://hypothesis.readthedocs.io/en/latest/quickstart.html
- Independent tests/reference compiler pattern:
  https://www.anthropic.com/research/building-c-compiler
- OpenCode server and permissions:
  https://opencode.ai/docs/build/plugins/server
  https://opencode.ai/docs/permissions/
  https://opencode.ai/docs/agents/

Synthetic tests are metadata-only. No actual GDS fixture, generated code,
runner/tool invocation, model tokens or speed measured. Compare real matched
tasks with same frozen gates; measure parent actual input/output tokens for
localization, selecting/writing gate recipe (amortize only observed reuse),
review, correction and integration; Qwen tokens and verified wall time,
approval wait/runner overhead, first-pass and repair counts. If parent
gate + review + repair cost >= parent-direct baseline, do not force further
worker retries. Limit future retries per explicit policy; no paid model used
for local tuning. Never report simulated tests as real model quality or
token/time savings.
