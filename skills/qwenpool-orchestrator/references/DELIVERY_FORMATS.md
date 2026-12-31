# Optional worker delivery formats

Choose delivery format by independently accepted work per wall-clock minute and first-pass reliability, not raw output size. Use this reference when selecting or benchmarking a format; don't pin it into every worker prompt. Preserve the worker's low-level autonomy and the parent's independent acceptance role. All read/write, authorization, lease, resource, context and local/free-profile limits still apply.

## Choose the smallest reliable delivery

| Format | When appropriate | Contract |
|---|---|---|
| Exact whole-file replacement | Small complete file, substantial changes, or a compact format that repeatedly fails to apply. | Give the worker the exact authorized base file. Return the complete replacement without omissions or placeholders; verify allowed path, base hash and unchanged unrelated behavior. |
| Compact exact patch | Small localized changes in one or several known files when measured apply reliability justifies fewer tokens. | Provide precise authorized anchors/read access. Return a strict structured patch with exact relative path, base SHA-256, unique old text (or exact bounded range) and replacement text; declare max operations/bytes. |
| Bounded autonomous edit | Only when existing approved tool interfaces are demonstrably reliable and the scope warrants them. | Worker independently inspects and edits only exact allowed paths and runs named existing checks if needed; parent independently inspects resulting diff and verifies. |

Never widen permissions to compensate for format errors. An exact read may retain prior effective allow only within the explicitly owner-authorized task scope; prior ask and edit remain ask. Confirm current native permissions and file identity before execution. Exact reads are pre-authorized only within the explicit task scope; unrelated files, arbitrary shell or further external access require separate authorization. A stopped or failed broad read loop is not a reason to give the worker the whole repository. Don't make the parent invent implementation steps or write the worker's patch.

## Separate protocol validity from functional acceptance

1. **Strict delivery gate:** parse the one declared format, reject missing/extra fields, trailing text, duplicates, placeholders, out-of-scope paths, traversal/symlinks, stale base hashes, nonunique anchors, conflicting/overlapping hunks, or byte-budget violations. Validate every edit against its exact original base before staging. Apply atomically using the authorized editor/transaction, or fail without partial mutation. Never search for “approximately the right” text or silently patch a different range.
2. **Narrow deterministic recovery (optional, predeclared):** if the only defect is a missing or extra outer fence around an otherwise valid single JSON payload, normalize precisely that wrapper according to the declared format; if the only defect is a documented uniform leading-indentation offset, recover only by a reversible exact transform validated against one unique authorized base anchor, preserving relative indentation and replacement semantics. Rerun every strict check. Reject ambiguous/different anchors, changed tokens, mixed indentation, and any correction that needs interpretation or generated code. No fuzzy patching, general whitespace normalization, guessing, broadening permissions, or parent-authored logic. Record the transform and original/recovered validator outcomes. Deterministic recovery is **not** a strict first-pass protocol success and does not silently count as a model repair call.
3. **Independent functional gate:** after valid staging/application, run frozen independent checks for requested behavior, unchanged regressions, syntax/build, scope and UI/browser/runtime where relevant. Qwen may run authorized existing checks but cannot alter the acceptance oracle or self-certify. If it fails, allow at most one focused worker repair with public failure evidence. Any parent implementation change is a separate fallback, not a worker-only success.

## Reusable frozen gates

- **Protocol fixtures:** valid exact whole/compact delivery; wrong hash/path; duplicate/overlap/nonunique old text; malformed JSON; outer fence or one uniform indentation transform; rejection of trailing text, arbitrary whitespace/fuzzy matches and partial multi-file application. Freeze positive and negative cases, expected strict result and expected recovery result independently.
- **Functional fixtures:** public pinned base, one small real task with exact file boundary (e.g., CSV helper edge cases) and one multi-file task (e.g., UI behavior with independent browser checks where required). Test fail-to-pass, unchanged pass-to-pass and scope/format invariants; reset workspace for each matched run. Never expose hidden verifier answers to the worker.
- Report strict first-pass delivery, deterministic recovery count/result, independent first-pass functional result, final acceptance, model repair count, parent fallback, total parent/worker tokens if actually exposed, native prefill/decode and full wall time through review. Compare equivalent frozen held-out tasks, vary one factor at a time, and use host-specific calibration rather than extrapolating between quantizations, runtimes, templates or hardware.

## Limited observations motivating the design

- A broad loop reached 20 files / ~35K context and was stopped. A constrained exact-read run avoided that output bloat but brittle search/replace edits failed; an exact small single-file whole write was accepted.
- On one matched three-bug task, compact JSON used approximately 65% fewer primary generated tokens and 53% less measured native inference time; strict fence/leading-indentation errors required the narrow deterministic recovery path (no parent implementation logic or model repair calls). This is not a strict protocol first-pass result or a universal speed claim.
- Two later bounded real tasks (CSV helper about 37s, 65 combined independent and legacy checks; two-file UI patch about 49.5s, 67 combined independent and legacy checks) reached functional first-pass acceptance with exact authorized reads and no additional approval step, with limited indentation normalization. Report any normalization separately from strict protocol success. These small samples motivate further controlled trials, not global defaults.

## Credits

Independent adaptation of [Aider edit formats](https://aider.chat/docs/more/edit-formats.html), [Aider troubleshooting](https://aider.chat/docs/troubleshooting/edit-errors.html) and [SWE-agent agent-computer interfaces](https://swe-agent.com/latest/background/aci/). Their format/tool tradeoffs inform this design; no implementation was copied or installed. This document is review-only and grants no runtime features or permission.
