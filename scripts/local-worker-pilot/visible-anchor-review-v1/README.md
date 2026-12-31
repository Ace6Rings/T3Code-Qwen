# Private visible anchor-ID output review (source-only)

This narrow deterministic wrapper addresses one delivery issue: a complete anchor-patch-v1 JSON object observed in a visible worker response may be wrapped by one whole JSON Markdown fence. It is a **manual/private review lane**, not a native response mode or authenticated transport. No dispatch, model call, lease/cancellation/drain authority, file reads/writes, application or execution. Existing strict raw/native route is unchanged. Do not feed the wrapper result into native admission/receipt or represent visible server-normalized output as engine raw bytes.

The prior reviewed compileAnchorPatch accepts strict raw JSON only; ordinary compact-patch-v2 supports a distinct fenced response contract but cannot parse anchor-patch-v1 without broadening or rewriting response custody. This wrapper reuses actual reviewed anchor compiler unchanged and does not create a new compact authority.

## Exact explicit parent opt-in

Parent already holds the pinned predeclared private anchor map and current approved base snapshots. Supply frozen VisibleAuthority (existing AnchorContract without response_sha; protocol, task_id, generation, anchor_map_sha, allowed), exact observed visible UTF8 bytes as canonical base64, SHA256 of those **visible** bytes, and one explicitly chosen mode:
- visible-raw-json: no normalization; strict existing parser rejects fences/extra data.
- visible-one-json-fence: only an entire lower-case json fence, opening three backticks plus json and LF or CRLF; closing same EOL plus exactly three backticks; at most ONE final same-style EOL. No trim, prefix/suffix prose, extra delimiters, multiple/nested fences, fuzzy JSON extraction, or auto fallback. Preserve every byte of body including JSON whitespace and physical newline style. An interior triple-backtick sequence is conservatively rejected in fenced mode even if literal data; an otherwise valid raw JSON replacement may contain it in explicit raw mode.

Input visible bytes <=65,536, valid UTF8 and canonical base64, no bare CR or mixed physical LF/CRLF. Exact visible SHA must match; normalized body must be nonempty and bounded. No JSON rewrite, duplicate-key normalization, code correction or recovery. Existing anchor/compact compiler independently validates duplicate decoded keys, extra fields, exact IDs once, old byte/base/map SHA, unique anchor ranges, UTF8, replacement/newline/size/no-op and actual strict compact edit. Replacement newlines encoded as JSON escapes remain subject to existing compiler's exact decoded newline guards.

verifyParentApproval(opaque) is **required existing trusted parent authority**: explicit private visible-only opt-in, same actual frozen authority object, current scope/authority, selected exact mode and actual visible SHA. No default or worker-supplied mode/key/approval. This wrapper is not authentication itself; existing authorized caller must keep exact current scope/map and snapshots, respect source disclosure/consent, and supply proof from trusted parent. It does not issue durable claims or dispatch/lease decisions.

Return PRIVATE_VISIBLE_REVIEW_ONLY_NOT_NATIVE_OR_APPLY with capture_source visible-only-native-provenance-unknown, normalization kind, exact visible_response_sha and normalized_response_sha (equal for raw, distinct for fence), both byte counts, pinned map SHA, and existing immutable anchor_plan. **Inner anchor_plan.raw_response_sha is only the SHA of the normalized bytes actually passed to its compiler**, not a native receipt. No transport evidence, generated token/finish proof, physical drain, native grammar claim or apply permission. Visible API/UI output may already be normalized by provider/backend; do not assert engine raw provenance even when there was no local fence removal. Strict structural/scope success does not establish semantic correctness; parent runs frozen independent tests and decides later action under normal authority.

Real BD/BB worker output in the observed workflow was complete exact fenced JSON; manual parent removed only one fence, no code correction, and independently accepted. This wrapper automates only that mechanical visible-delivery step for an explicitly approved case. It does not improve model code quality, native generation, token/s, or establish raw output fidelity. If native raw receipts are required, use the existing strict authenticated native path; do not silently fall back to visible-normalized review.

## Offline tests and pinned dependencies

Node24+ `node --test visibleAnchor.test.mjs`. No external packages, no I/O/model invocation. Archive includes only visibleAnchor.ts, visibleAnchor.test.mjs, docs and manifest. Extract beside exact separately reviewed source dirs:
- ../anchor-id-v1/anchorPatch.ts SHA256 e77e3c1060cbc2be0d308bf00f11ddd663df5e9a798ca67ea81bb87c72b6523b
- ../packet-bridge-v1/compactPatch.ts SHA256 46b21cde2357ad993e4d1b9926ef48c8d2c9a452d1e2ef480fe1c267b74774d9

55/55 synthetic offline tests passed under Node 24.24.0, including exact actual compiler candidate equivalence, raw/fence digests, LF/CRLF, duplicate escaped keys, malformed/extra/prose/multiple/fuzzy fence rejection, invalid UTF8/oversize, unchanged decoded newline scope, stale/foreign parent/map/base/digest and callback mutation. Trusted mock opt-in uses private object identity, not real authentication. No static TS compiler run, native/transport proof, live deployment or repository changes. Independent source review required.

Repository port: sibling import paths and exact adapted compiler SHA only; no runtime activation or native provenance.
