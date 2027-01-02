// Qualify the actual emitted preload, without running Electron or weakening its sandbox.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { parse } from "acorn";

const file = process.argv[2] ?? path.resolve(import.meta.dirname, "../dist-electron/preload.cjs");
const source = fs.readFileSync(file, "utf8");
const ast = parse(source, { ecmaVersion: "latest", sourceType: "script" });
let directRequires = 0;
function walk(node) {
  if (typeof node !== "object" || node === null) return;
  if (node.type === "ImportExpression") assert.fail("dynamic preload import");
  if (node.type === "Identifier" && node.name === "require") assert.fail("indirect preload require");
  if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "require") {
    assert.equal(node.arguments.length, 1);
    assert.equal(node.arguments[0].type, "Literal");
    assert.equal(node.arguments[0].value, "electron", "sandbox cannot load arbitrary package imports");
    // Reject aliases/dynamic references; count remaining require uses separately.
    directRequires++;
    for (const n of node.arguments) walk(n);
    return;
  }
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(walk);
    else walk(child);
  }
}
// Every require must directly name Electron.
walk(ast);
assert.ok(directRequires > 0, "expected direct electron require");
const globals = new Map();
const expected = Object.freeze([{ id: "primary", httpBaseUrl: "http://127.0.0.1:12345/", wsBaseUrl: "ws://127.0.0.1:12345/" }]);
const invoked = [];
const electron = {
  contextBridge: { exposeInMainWorld: (key, value) => { assert.ok(!globals.has(key)); globals.set(key, value); } },
  ipcRenderer: {
    sendSync: (channel) => channel === "desktop:get-local-environment-bootstraps" ? expected : channel === "desktop:get-local-environment-enabled" ? true : null,
    invoke: (channel) => { invoked.push(channel); return Promise.resolve(null); },
  },
};
vm.runInNewContext(source, {
  require: (specifier) => { assert.equal(specifier, "electron"); return electron; },
  process: { platform: "win32", contextIsolated: true, versions: { electron: "44.13.3" } },
  window: { addEventListener: () => {} },
  document: { fullscreenElement: null, addEventListener: () => {} },
}, { filename: path.basename(file), timeout: 3000 });
const bridge = globals.get("desktopBridge");
assert.ok(bridge, "desktopBridge must exist before renderer initialization");
assert.ok(globals.has("__clerk_internal_electron"));
assert.ok(globals.has("__clerk_internal_electron_passkeys"));
assert.equal(bridge.getLocalEnvironmentEnabled(), true);
assert.equal(bridge.getLocalEnvironmentBootstraps(), expected);
assert.ok(invoked.includes("desktop:sync-html-fullscreen"));
console.log("Sandbox-compatible main preload: exact allowed require, desktop bridge + primary bootstraps + Clerk bridge verified.");