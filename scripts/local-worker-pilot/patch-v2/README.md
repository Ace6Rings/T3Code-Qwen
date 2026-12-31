# Exact compact patch compiler v2 — source-only TypeScript pilot

Portable local/caller-side deterministic patch planner. It consumes exactly
the trusted caller-supplied assistant-visible response bytes and authorized
base snapshots; never reads repository files, calls a model, invokes commands,
writes files, or dispatches. Node built-in crypto/util/Buffer only. Node 24.24
native TS import/test executed; no package installs or Python runtime.
Application typecheck/build and real adapter integration remain separate.

## Protocol

Trusted Contract binds explicit protocol "compact-patch-v2", task ID/generation,
SHA-256 of exact captured response bytes, predeclared response format
("raw-json" or "fenced-json"), and one through four canonical relative
paths with exact base SHA. The prior reviewed v1 artifact is unchanged. For each path,
indent_recovery defaults false unless explicitly opted by trusted caller;
newline_for_no_eol is null or explicit "lf"/"crlf" for a source having no
existing newline. allowed_old_sha null authorizes file-level scope; a nonempty
list of actual old-anchor hashes restricts exact matched source bytes even
after indentation recovery. Parent determines appropriate scope; pure compiler
cannot establish actual filesystem or owner permissions.

Pass exact BaseSnapshot list (path, sha256, bytes_b64) for every allowed file
and response_b64 (canonical base64 encoding of actual visible response bytes).
The payload itself is strictly a single raw JSON object:

    {"protocol":"compact-patch-v2","edits":[{"path":"src/parser.js","kind":"line","old":"  return 1;","replacement":"  return 2;"}]}

The observed earlier compact output used plain JSON with changes/file/old/new.
That is NOT a v2 wire alias: compiler rejects missing/wrong protocol, changes,
file, new, extra fields and mixed formats. Prefer explicitly prompting worker
with v2 schema. If an authorized caller intentionally supports a legacy
response, select/version its exact schema before dispatch; strictly parse one
object with decoded duplicate-key rejection, bounds, exact fields and trusted
path/anchor scope, then map validated change fields to v2 (file to path, new
to replacement, old unchanged). The caller must supply an explicit predeclared
line/substring kind from task contract, never infer or guess it. Preserve
original captured response SHA, translator/version identity and exact canonical
translated response SHA in caller approval/audit, then compile only the v2
bytes with their trusted SHA. No automatic detection, retries, permissive
aliases or semantic repair is provided here; translation is not implemented.

Or predeclare fenced-json, in which case the exact response must begin with a
single JSON Markdown opening fence and end with its matching closing fence.
LF and CRLF wrapper supported, one optional final newline, no prose, nested
fence or second wrapper. Raw-json mode never unwraps. Only expected
object/array/string values are permitted; keys decoded before duplicate
detection, exact schema, no extra fields/trailing tokens, bounded decoder
depth/nodes. Source and response are strictly valid UTF-8, canonical base64
and exact hash; no lone CR, unpaired surrogate or disallowed control chars.

## Matching

- line: old is exact nonempty nonblank entire line content (not separator).
  Count occurrences in original file; exact single match only. Existing line
  ending is left intact; replacement may have internal newlines but no trailing
  newline. Empty replacement blanks line content, not its separator.
- substring: old is exact nonempty bounded substring, including exact CRLF
  for multiline source anchors; search all original text and reject duplicates,
  including overlapping occurrences. Never attempt recovery for substring.
  A substring cannot cut between CR and LF of a CRLF pair; final candidate
  is revalidated as strict UTF-8 text with uniform preserved newline style.
- If line has no exact match and trusted indent_recovery true, compare only
  after removing ASCII spaces/tabs at start. Actual body, including all
  internal/trailing whitespace, must match exactly one complete line. Do not
  recover duplicate exact lines, multiple normalized matches, partial matches,
  or empty/whitespace-only old. Record "indent-recovered" separately from
  "strict". For each nonempty replacement line, require leading old anchor
  indentation prefix, shift it to actual source prefix and preserve relative
  remaining indentation. Dedents outside old prefix reject; empty internal
  blank lines remain empty. No other normalization/fuzzy patching.
- Preserve uniform existing LF or CRLF throughout inserted replacement
  lines. Source mixed line endings reject instead of guessing. No-EOL source
  requires explicit trusted newline preference for multiline insertion.
- Locate every edit against original bytes, reject overlap before constructing
  candidate; apply descending offsets in memory only. Reject no-op edit and
  no-op candidate. Return UTF-8 byte offsets, actual old and replacement SHA,
  strict vs recovered counts, changed file exact base64 immutable bytes and
  SHA, canonical base/result manifest hashes including unchanged allowed
  file, response/contract/plan hashes. Candidate data deeply frozen. Caller
  should not retransmit base64 bytes into parent model; use prior caller
  adapter's one exact localized review and hash-bound approval.

Bounds: max 4 files of 2 MiB each, **4 MiB aggregate original base bytes
and 4 MiB aggregate resulting candidate bytes including unchanged files**.
The prior implicit two-file aggregate limit remains unchanged. Raw response
64 KiB, 8 edits, old 12 KiB and replacement 32 KiB each, aggregate actual
new bytes 48 KiB all unchanged. One out-of-scope/stale/ambiguous edit rejects
the complete in-memory plan; no partial apply. Stream line
scanning (no in-memory array of every file line). Canonical safe portable
relative ASCII paths only, casefold duplicate aliases rejected, no traversal,
devices, ADS/backslash, root paths or arbitrary fields. These lexical checks
are not proof of actual filesystem identity. Real adapter must independently
verify canonical authorized disposable-clone paths, symlinks/hardlinks,
file IDs, full manifest, permission/consent and base revision; lock and
atomic CAS at application, inspect generated content, independently verify
with approved restricted runner, and enforce replay/stop/journal. This
module never applies an edit or claims an authorized filesystem write.
Source bytes copied out of canonical base64, no mutable input/output buffers
or live shared references. Trusted same-realm input plain metadata; proxies,
getters and sparse arrays blocked, not arbitrary JS sandbox.

## Test / measured usage boundary

    node --test compactPatch.test.ts

Synthetic direct-text and byte fixtures only; tests cover LF/CRLF,
multiline relative indent recovery, ambiguous and overlapping lines/substring,
one/two/three/four-file candidates, over-cap/missing/unauthorized/ambiguous
four-file failures and aggregate base/candidate limits, stale/mutated base, unauthorized path/anchor,
malformed/double wrappers, strict version/legacy rejection, duplicate decoded keys, no-op, size/Unicode and
metadata defenses. No model, real private GDS file, runtime token, actual test
runner, or physical benchmark involved. Strict protocol acceptance and
deterministic recovery are not functional acceptance; root must record them
separately from actual verified test/quality outcomes in real trials.
Measure matched whole-file vs compact patch with fixed task, scope, model,
reasoning, true prompt/output tokens and actual independent acceptance; no
universal speed or accuracy claims from these unit tests.
