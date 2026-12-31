# Optional anchor-ID response adapter (review-only)

This is a pure, opt-in source prototype for a parent-approved fixed old-text replacement. It does not change the existing compact-patch-v2 compiler, invoke a model, read/write files, start a process, access credentials/network, issue authorization, apply a patch, or validate semantic correctness. No implementation or installed runtime is activated.

## Narrow worker response

Only this raw JSON envelope is accepted, with exact decoded keys, any key order, no fence or leading/trailing non-JSON text:

```json
{"protocol":"anchor-patch-v1","edits":[{"anchor":"a1","replacement":"new text"}]}
```

Every parent-declared anchor ID must be returned exactly once. The worker never returns real paths, old text, edit kind, byte ranges, SHA, authority, command/tool instructions, or arbitrary fields. JSON string tokens are decoded without first parsing the entire document; duplicate **decoded** keys (including Unicode escapes), unknown fields, bad types, trailing content, invalid UTF8, unpaired surrogates, disallowed controls and malformed JSON reject. Replacement strings are inert proposed candidate text, never shell/tool instructions. Even malicious-looking text *within a replacement string* is still candidate code in its exact approved span: independent parent inspection/tests, not string filtering, establish semantic acceptability. No fuzzy search, path substitution, indentation recovery, fallback to broader edits, or self-authored acceptance.

## Trusted parent predeclaration and receipt

Before dispatch the existing parent/bridge authorization must establish an immutable private map from worker IDs to exact approved file spans, base SHA, old SHA, and explicit no-EOL newline policy. Only necessary ID, allowed old content/context, and acceptance contract need be exposed to the authorized worker. Keep actual paths/map, base snapshots and trusted evidence in the parent; source scope and disclosure consent are external requirements. Pin map SHA in the existing approved packet/dispatch custody; this function does not issue or authenticate the digest. Do not let the worker pick or supply it.

The canonical map digest is SHA256 of UTF8 bytes of the following JSON.stringify object, with exactly this key order and parent-issued file/anchor array order:

```js
{protocol:"anchor-patch-v1",task_id,generation,allowed:
  allowed.map(f=>({path:f.path,base_sha:f.base_sha,
    newline_for_no_eol:f.newline_for_no_eol,
    anchors:f.anchors.map(a=>({id:a.id,start_byte:a.start_byte,
      end_byte:a.end_byte,old_sha:a.old_sha}))}))}
```

After authenticating exact raw response bytes/receipt through the existing one-use bridge/lease gates, call compileAnchorPatch with:
- AnchorContract: protocol, task_id, generation, response_sha (actual authenticated raw response), anchor_map_sha (predeclared trusted map), allowed.
- Same original/current verified BaseSnapshot records (path, sha256, bytes_b64) the existing compiler uses.
- Strict canonical base64 of raw visible response.

The adapter independently validates and reconstructs the map digest. A stale digest rejects. It verifies all snapshots/authority paths/base SHA, valid UTF8, each exact byte span within base, exact old SHA, globally unique occurrence of old bytes within that file (including overlapping duplicate occurrences), no intersecting anchors, no duplicate IDs or case-colliding paths. Byte ranges must not bisect codepoints or CRLF. All declared anchors must be selected once; no implicit subset or extra edit. The base bytes and authority remain parent-controlled. This pure helper is not a durable ledger, authentication or replay guard; use existing parent authority and packet custody. Never recompute a new map pin in response to a worker result.

Raw response <=65,536 bytes, <=8 declared/returned anchors across <=4 files, old span <=12,288 bytes, replacement <=32,768 bytes each / <=49,152 bytes aggregate, base <=2MiB each / <=4MiB total. Canonical expanded response must still fit 65,536 bytes; a compact envelope cannot bypass underlying compiler caps. Mixed CRLF/LF or bare CR fails closed. Existing file newline style is preserved exactly, including newline-containing replacements; mismatched style is rejected rather than normalized. For a base with no EOL, insertion of EOL requires explicit parent-pinned lf/crlf policy. No implicit conversion is implemented, even though underlying compiler can normalize. Exact no-op rejects.

The adapter expands IDs only to trusted path, fixed kind substring, exact old bytes and proposed replacement, sets indent_recovery false, supplies exact allowed_old_sha, constructs deterministic compact-patch-v2 raw JSON, then calls the existing reviewed compilePatch. It independently checks each compiled edit's exact path/start/end/kind/strict match/old and replacement digest against the approved map and candidate. It returns private-plan status, authenticated raw response hash, expanded response hash, map hash, binding list and the existing immutable compact plan. No application authority; even compiler success does not establish correctness.

## Integration limits and evaluation

Current packetBridge accepts compact-patch-v2 only. Do NOT pass this envelope as a compact response, silently rewrite raw receipt hashes, or auto-fallback after rejection. Any future opt-in bridge path must be reviewed as an additive versioned response format: existing trusted parent issues map digest in approved immutable packet scope, exact raw receipt identity and one-use admission preserved, this adapter produces separately identified expanded compiler bytes and private candidate, then existing LeafBudget accounts actual tokens, parent independently verifies and may explicitly apply. No native adapter or routing changes here.

The observed actual AN FDTD pilot used a fixed 608-byte anchor: the worker's envelope was valid but the proposed implementation failed semantic acceptance. This adapter addresses only old-text echo and delivery/scope risk, not that code defect. A synthetic 608-byte anchor with arbitrary 26-byte replacement yields 99 raw bytes in the ID envelope vs 741 raw bytes in ordinary compact JSON (642 fewer wire bytes, 86.6% lower); this is a synthetic byte comparison, not the actual AN response, token-count savings, inference throughput or quality result. A strong parent must still define exact behavior, independent tests and bounded repair/cost policy. Measure accepted work/time, not envelope validity alone.

## Verification

The adapter imports the exact previously independently reviewed `../packet-bridge-v1/compactPatch.ts`, SHA256 `46b21cde2357ad993e4d1b9926ef48c8d2c9a452d1e2ef480fe1c267b74774d9`. Do not substitute or reinstall dependencies from the internet. This prior source is separately available and not duplicated inside this archive. Extract in a directory alongside the exact reviewed compiler folder; verify the pin, then `node --test anchorPatch.test.mjs` with Node 24+. No external packages, no live inference. Tests use synthetic source and actual compact compiler, including exact equivalence, multiple anchors/files, malformed duplicate/escaped keys, stale map/base, invalid UTF8, newline and size gates, ambiguity and injection-shaped metadata. 61/61 executed locally under Node 24.24.0; no separate static TypeScript compiler run.
