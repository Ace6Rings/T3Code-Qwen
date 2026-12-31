# Optional bounded worker autonomy benchmark

Use this reference only when comparing implementation-worker modes; do not inject it into every task. Apply the existing host consent, resource/lease, model/effort, local/free profile and portable calibration gates. A parent should orchestrate and verify, not reason through or write the worker's implementation.

## Responsibility contract

- Parent freezes user-facing requirements, allowed read/write files, base revision/hash, interfaces, independent fail-to-pass and unchanged pass-to-pass gates, scope and resource limits. Describe *what* must hold, not an implementation algorithm or a near-complete patch. Prepare checks independently before implementation, keep hidden verifier cases and reference solutions outside worker context, and don't author a parallel solution while waiting.
- Qwen owns low-level inspection, reasoning, implementation and debugging inside its lease and exact file boundaries. It can run specified existing tests if the mode permits; it cannot modify the independent verifier, change acceptance expectations, declare its own acceptance, or add unapproved dependencies/tools/network/files. If an assigned task produces tests, those are deliverables, not the independent acceptance oracle.
- Parent validates the actual base/output/scope, applies a patch-only artifact or reviews the bounded autonomous edit, independently runs unchanged frozen gates and integrates only verified outputs. Ask for at most one focused repair with the observable failing condition, not hidden test answers or parent-authored code. If no pass, stop or make a separately authorized handoff; record any parent-written production correction as fallback, not a Qwen-only success.

## Compare two modes on the same frozen task pack

| Mode | Worker packet and powers |
|---|---|
| Patch-only | Direct exact authorized excerpts and a contract; worker returns minimal unified diff or requested artifact, no tool mutation. Parent applies in scoped hash-bound editor and verifies. |
| Bounded autonomous | Exact allowed read/write paths and same contract; worker chooses implementation, may inspect approved files and run named existing checks, edits only allowed targets within time/tool/resource limits. Parent independently snapshots and verifies result. No arbitrary shell or acceptance edits. |

Use matched profiles, equivalent base workspace, task/verification hashes and declared cache condition; counterbalance order, use at least two distinct held-out tasks with repeated samples and the existing qualification floor. Freeze both arms before holdout. Record tool overhead and actual execution, not hypothetical parallelism.

## Minimal worker packet

    TASK: <id/base hash> | MODE: <patch-only or bounded-autonomous>
    OUTCOME: <one required behavior, interface, invariants and edge cases>
    SCOPE: read <exact files/excerpts>; write <exact paths>; exclude <verifier/other files>
    POWERS: <patch only, or approved read/edit and named existing test commands>
    CONTRACT: <observable public requirements, unchanged behavior, error semantics>
    LIMITS: <time, calls, resource/size budget>; no unrelated changes
    DELIVER: <diff or hash-bound scoped receipt + public check results>
    STOP: scope/ambiguity/resource error; no self-authored acceptance

Do not add implementation steps unless the user specifically requires a particular algorithm or method. A focused clarification should establish a missing requirement, not do the implementation on the parent's behalf.

## Measure the whole workflow

Primary result: independently verified **first-pass and final acceptance**; total wall time and parent tokens per accepted task, including failures. If an arm is slightly slower to generate but wins first-pass or reduces correction time, prefer its measured accepted-work result; do not weaken gates.

Record actual parent input/output/reasoning/cache tokens (where independently exposed, null if unknown) across task decomposition, packet writing, verifier authoring, approvals, receipt review, repair prompts, integration and final verification. Count parent preparation that occurs before the worker dispatch. Include all strong-model calls, not just their final answer; no estimates or cost claims for missing counts. If shared setup is genuinely reused, report it separately and predeclare equal amortization across matched arms. Independently log worker native tokens and prefill, decode, queue, tools, approval waits, application, tests, resource guard interruptions, repair and complete elapsed time; avoid double-counting overlap.

A premium Sol comparison is optional and limited to one measured trial only after explicit user confirmation, available budget, frozen contract/gates and a justified hypothesis. Never use it to tune or repair the local-only mode. No live deployment, provider change, paid call or host access is authorized by this reference.
