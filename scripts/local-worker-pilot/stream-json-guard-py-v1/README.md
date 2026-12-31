# Raw JSON visible-output streaming guard (source-only advisory prototype)

Explicitly opt-in **machine-delivery lane only**, where the trusted parent requires a single raw JSON object. The guard accepts incremental UTF-8 bytes from the selected request's visible assistant content, not SSE wire framing, reasoning, tool calls, chat prose, or fenced/markdown/coding conversations. It performs no file/network/engine access, no model invocation, no abort/cancel, no retry, and no permission or authorization change.

It keeps scoped decoded object keys; a repeated key in the same object is rejected as soon as the second quoted key finishes, even before its colon/value. Distinct objects may have the same keys. Escaped equivalent keys (including UTF-16 surrogate pairs) collide; Unicode scalar keys are not normalized or case-folded. Unpaired escaped surrogates are rejected when the string closes. Other definite lexical/structural errors reject, incomplete syntactically plausible prefixes remain PENDING until explicit EOF. Invalid UTF-8 and trailing non-whitespace reject. Inputs are bounded by at most 256 KiB total UTF-8, 32 nested containers, 4096 encountered keys and 4096 characters per decoded key. Lower explicit caps are allowed. Internal bounded strings/keys exist in memory while parsing; no content is emitted in observations. A later invalid UTF-8 byte within the same chunk may be reported before an earlier duplicate because the decoder validates the chunk first. No exact byte-position claim.

- PENDING: keep reading, no result acceptance.
- COMPLETE_PREFIX: root object closed, but subsequent bytes can invalidate it. Not acceptance or stop trigger.
- REJECT: advisory malformed output or policy cap (sticky); no authorization to stop hardware. Generic fixed reason only, no source echo.
- VALID_SYNTAX: after explicit finish, only no lexical/duplicate-key violation under this raw-object contract. It is **not** provider finish success, schema/finite-value/semantic correctness, verified candidate, or apply authority. Full independently trusted strict parser and semantic gates still required. Numeric syntax is checked without allocating huge numbers, so numeric magnitude and finite conversion need later contract validation.

Do not use this guard for normal chat or code, reasoning traces, unknown mode, or provider errors. A production adapter would need explicit trusted lane opt-in, authenticated request/generation identity and assistant-visible content only, no mixed stream or hidden-reasoning access, bounded chunk size and timeout. A REJECT may support an independently authorized *request-scoped* early stop, not agent-wide cancellation. Stop the affected request only through the existing transport authorization, wait for actual backend physical drain/terminal evidence before releasing the resident slot, and block automatic continuation only if native lifecycle support is separately verified. Missing/ambiguous/stale evidence means no live action. Current prototype cannot reduce actual generation or avoid continuation by itself.

## Tests

PYTHONDONTWRITEBYTECODE=1 python -m unittest -q

Independent synthetic unit tests include repeated KiCad-shaped end key, every two-way chunk split of escaped/unicode keys, single-byte valid JSON split, nested scope, partial literal/number/string/UTF-8, byte/depth/key caps, late trailing data and sticky rejection. No actual KiCad output or user data used.

Potential controlled benchmark after separate integration authorization: replay the same approved visible invalid sample into both reference and guard, compare first conclusive rejection and generated output count only when an authenticated transport and physical drain exist. Compare complete valid and invalid real leaf candidates against full strict parser and semantic gates. No accepted output loss or false success, no fallback on raw-mode ambiguity, no claims of time/token savings without measured transport. Keep final validation unchanged.
