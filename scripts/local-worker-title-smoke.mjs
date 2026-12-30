import assert from "node:assert/strict";
import { test } from "node:test";
import { localWorkerTitle as title } from "../packages/provider-opencode/src/server/v2/localWorkerTitle.ts";
const input = { configuredModel: "poly-local/qwen4", selectedModel: "poly-local/qwen4", external: false, supported: true, seedTitle: "Implement formatter" };
test("opt-in deterministic title matches seed without model call", () => {
  assert.equal(title(input), input.seedTitle);
  assert.equal(title({ ...input, seedTitle: "  " }), "Local worker");
  assert.equal(title({ ...input, seedTitle: undefined }), "Local worker");
});
test("default, external and model switch retain native title", () => {
  for (const change of [{ configuredModel: undefined }, { selectedModel: "cloud/qwen4" }, { external: true }, { supported: false }]) {
    assert.equal(title({ ...input, ...change }), undefined);
  }
});
