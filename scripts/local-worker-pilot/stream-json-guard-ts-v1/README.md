# TypeScript raw visible-JSON streaming advisory guard

Dependency-free apart from Node's built-in util, for a possible future T3/OpenCode adapter. Source-only, not wired into T3 or inference. Node24.24.0 tested using the built-in type-stripper, not a production T3 build.

Use only on a separately authorized, explicitly raw JSON **single object** machine-output leaf. Feed actual assistant-visible UTF-8 bytes on the exact authenticated request/attempt, not SSE framing, hidden reasoning, tool calls, ordinary coding or chat, markdown/fences. Each guard owns one logical stream, never reset/reuse. No file/network calls, model invocation, native cancellation, completion authority, retry, permissions or app changes.

- PENDING: possibly valid prefix; no acceptance.
- COMPLETE_PREFIX: root object closed, but trailing bytes may invalidate it; not a stop trigger or final success.
- REJECT: sticky advisory fixed reason for definite invalid JSON, duplicate or cap. Same-object decoded duplicate keys reject when key's closing quote arrives, before its value; other objects have independent key sets. Escaped keys including surrogate pairs are equivalent; no case-fold or Unicode normalization. Strict UTF-8 incremental scalar decoder rejects impossible second bytes before any additional bytes arrive; raw BOM, non-ASCII outside ordinary string, and unpaired escaped surrogates (checked upon string close) reject.
- VALID_SYNTAX: explicit finish plus no syntax/duplicate violation. Does not prove schema, numeric range/finite conversion, semantic correctness, successful provider finish, test acceptance, or apply authority.

Bounds default/max 256 KiB input, 32 nested containers, 4096 encountered keys, 4096 decoded scalar characters per key. Lower positive integer bounds permitted. Uses native typed-array byte length/buffer access (rather than overridden properties), rejects Proxy and shared-buffer inputs, trusted same-realm adapter/options assumed. Bounded in-memory key/string content, no logs/content emitted. Exact byte position is not reported. Python chunk decoder may report a later invalid UTF-8 byte before an earlier duplicate in the same chunk; TypeScript instead processes byte-by-byte, so mixed-error reason ordering may differ. Both reject. No runtime state or telemetry claims.

Future integration gate: verify explicit local mechanical lane/owner consent and immutable assignment, provider request/model generation and attempt fence before any dispatch; feed selected visible output only. A REJECT can be a reason to request existing authorized request-specific abort, never an independent authority. Independently confirm physical drain/release before freeing slot, and verify native continuation policy; unknown/stale/missing evidence disables live action. Full existing strict parser, schema, artifact and independent verifier remain intact. Never use on other lanes. No simulation of actual saved tokens or throughput here.

## Tests
```
node --experimental-strip-types --test streamGuard.test.ts pythonParity.test.ts
```
15/15 unit cases, including 100 deterministic random valid objects and 437 recorded synthetic Python-reference status/reason traces (all splits of selected valid/invalid/duplicate UTF-8 samples and 100 random valid objects chunked one byte). Fixture generated from independently reviewed Python source SHA 47c4f3fb439fa2a329ea57d01215c9078064435c09923bab1b27e5173a98760d; no user/engine captures included. Parity is observed on fixture, not exhaustive parser equivalence. Existing actual Windows replay reported separately by parent, not conducted here.
