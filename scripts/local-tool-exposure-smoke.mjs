// Dependency-free smoke tests; run: node --test scripts/local-tool-exposure-smoke.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveLocalToolExposure as resolve } from "../packages/provider-opencode/src/server/v2/localToolExposure.ts";

const local = {
  configuredModel: "poly-local/qwen4",
  selectedModel: "poly-local/qwen4",
  external: false,
  supported: true,
};
test("explicit exact local model gets deferred proxy", () => {
  assert.equal(resolve(local), "deferred-proxy");
});
test("unset or empty setting retains eager tools", () => {
  for (const configuredModel of [undefined, "", " "]) {
    assert.equal(resolve({ ...local, configuredModel }), undefined);
  }
});
test("no wildcard or approximate, different provider/model matches", () => {
  for (const selectedModel of ["poly-local/qwen4-other", "cloud/qwen4", "poly-local/Qwen4", "poly-local/*"]) {
    assert.equal(resolve({ ...local, selectedModel }), undefined);
  }
  for (const configuredModel of ["*", "poly-local/", "poly-local/*/qwen4", "poly-local/*", "poly-local/qwen 4"]) {
    assert.equal(resolve({ ...local, configuredModel, selectedModel: configuredModel }), undefined);
  }
});
test("external and old servers never change exposure", () => {
  assert.equal(resolve({ ...local, external: true }), undefined);
  assert.equal(resolve({ ...local, supported: false }), undefined);
});
