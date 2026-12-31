# Optional structured-output delivery for a scoped Qwen leaf

Read only when the worker must return a machine-readable artifact (not ordinary chat or code with tools).

- First use the ordinary approved text-only mechanical lane, exact bounded task contract, independent verifier and exact anchor compiler. A schema constrains **shape**, not code semantics, authorization, scope, native reasoning, or correctness.
- For a local OpenCode v2.7 provider that supports model-variant `body`, add a request-specific or small reusable `response_format` object to the **already authorized project-only** mechanical variant. Retain the existing model/effort/cap, deny rules, actual executor permissions, `tools: []`/ `tool_choice: "none"` when verified compatible. No global default, provider/key changes, bypass, or external data. Never add source excerpts or secrets to a schema. Prefer neutral bounded IDs and a stable compact schema; exact parent-issued anchor map remains the authority.
- Provider body example (merge only the new member; this is not a complete config):

```json
{
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "anchor_patch_v1",
      "strict": true,
      "schema": {
        "type": "object",
        "properties": {
          "protocol": {"type": "string", "enum": ["anchor-patch-v1"]},
          "edits": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "anchor": {"type": "string"},
                "replacement": {"type": "string"}
              },
              "required": ["anchor", "replacement"],
              "additionalProperties": false
            }
          }
        },
        "required": ["protocol", "edits"],
        "additionalProperties": false
      }
    }
  }
}
```

The exact A/B used a neutral anchor enum VISIT/CLOSE/SNAP, not this generic example. An exact frozen parent map still rejects missing, duplicate, foreign or ambiguous anchors. One schema may be reused across tasks only after a matched quality/latency calibration.

## Measured local result, scope-limited

One Swift IQ3 RX6600 real GDS task first returned the correct patch in a whole JSON fence (34.404 s visible, 2963 prompt, 241 output at 44.7 tok/s). Project-only schema mode twice returned the exact same previously normalized JSON bytes **without visible fence**; pinned compiler candidate identical, frozen 5/5 after each. Trials: 24.989 s / 27.049 s visible; 3107/3108 prompt, 236 output at 51.1/54.1 tok/s. Auxiliary title prefill/cache and output differed, so no causal speed claim. This is evidence of successful structured delivery, not actual sampler enforcement. Do not claim that the generic schema above is measured.

## Native enforcement vs visible normalized delivery

Native PolyStrata XGrammar capability is conditional. Startup readiness or valid JSON alone is insufficient. The backend may fall back to prompt-and-validate, buffering/canonicalizing JSON including fences; non-streaming can also validate/normalize. The server can emit a structured-output error instead of success. Keep exact visible/raw provenance, don't silently call a normalized result native raw, and reject missing final usage/stop/receipt when required. For manually reviewed visible output, require explicit allowed normalization policy, exact digest, private semantic gate and independent tests. For enforcement-required automation, use the separately proposed source-only native-grammar evidence gate, which needs authenticated actual request-bound schema/format/compile match, sampler activation/no-fallback, correct current model/lease, raw digest/usage/stop and physical drain. It intentionally blocks if those facts are unavailable. Do not enable it until actual installed adapter supports them. Normal chat and manual reasoning selection are unchanged.

Sources: [OpenCode native variant body merge](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/ai/src/route/send.ts#L10-L38); [PolyStrata pinned conditional grammar and fallback](https://github.com/simplexai-labs/PolyStrata/blob/1d358f5cc985e559ff9ec0517c23836cb659e4a5/terminal/serve/server.py#L13336-L13362), [buffering/structured output](https://github.com/simplexai-labs/PolyStrata/blob/1d358f5cc985e559ff9ec0517c23836cb659e4a5/terminal/serve/server.py#L17622-L17671).

### Matched literal-ID failure calibration (additional real FDTD task)

For the same exact two-anchor reset fix and identical prompt, an A–B–B–A comparison changed only the project variant's response schema (neutral enum INVALID/VALID). Without the schema, both first replies reproduced the old source lines as anchor values (0/2 strict ID validity) while replacement code was correct. With the schema, both first replies used the exact required literal IDs and matched the independently accepted repaired candidate (2/2, 3/3 functional checks each). Primary output fell from 152/152 to 103/103 tokens; primary input rose ~142 tokens. Visible times: 35.126/34.678 s without schema, 52.519/23.309 s with schema. Auxiliary request length/cache differed; there is no demonstrated wall-time gain, guaranteed native enforcement, or general code-quality improvement. For repeated literal-ID formatting failures, consider this optional task-specific enum; never drop independent strict decoding, semantic tests, and authorization. Other failures (wrong code, no-op anchor, missing anchor) still reject. Source: [XGrammar token-mask semantics](https://github.com/mlc-ai/xgrammar/blob/main/docs/start/constrained_decoding.md) and [engine integration](https://github.com/mlc-ai/xgrammar/blob/main/docs/using_xgrammar/engine_integration.md).

For the narrowly recoverable case where every anchor field is exact unique old source instead of an ID, a separate source-only [private visible literal recovery review](../../../scripts/local-worker-pilot/visible-literal-anchor-review-v1/README.md) can produce a reviewed candidate with exact replacement bytes. Explicit trusted parent opt-in and frozen semantic tests are mandatory; never automatic fallback or native receipt. Actual replay matched the accepted reset candidate; no measured live speedup.
