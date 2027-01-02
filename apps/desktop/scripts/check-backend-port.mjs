// Mock-only startup port scan qualification. No actual socket or GUI is opened.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Layer from "effect/Layer";
import * as NetService from "@t3tools/shared/Net";
import { desktopBackendPortProbeHosts, resolveDesktopBackendPort } from "../src/app/DesktopBackendPort.ts";
const all = ["127.0.0.1", "0.0.0.0", "::"];
const local = ["127.0.0.1"];
const defaults = { platform: "win32", mode: "local-only", wslOwnsHome: false, portable: false };
for (const [label, options, expected] of [
  ["native Windows local-only", {}, local],
  ["Windows portable forced-local", { portable: true, mode: "network-accessible" }, local],
  ["explicit Windows LAN", { mode: "network-accessible" }, all],
  ["actual WSL primary", { wslOwnsHome: true }, all],
  ["Linux unchanged", { platform: "linux" }, all],
  ["macOS unchanged", { platform: "darwin" }, all],
]) {
  test(label, () => assert.deepEqual(desktopBackendPortProbeHosts({ ...defaults, ...options }), expected));
}
function scan(configured, hosts, isAvailable) {
  const calls = [];
  const effect = resolveDesktopBackendPort(configured, hosts).pipe(Effect.provide(Layer.mock(NetService.NetService, {
    canListenOnHost: (port, host) => Effect.sync(() => { calls.push([port, host]); return isAvailable(port, host); }),
  })));
  return Effect.runPromise(effect).then(result => ({ result, calls }));
}
test("local-only skips an occupied loopback port but never probes any wildcard", async () => {
  const got = await scan(Option.none(), local, port => port !== 3773);
  assert.deepEqual(got, { result: { port: 3774, selectedByScan: true }, calls: [[3773,"127.0.0.1"],[3774,"127.0.0.1"]] });
});
test("LAN preserves conflict detection on each original host", async () => {
  const got = await scan(Option.none(), all, (port, host) => !(port === 3773 && host === "::"));
  assert.deepEqual(got, { result: { port: 3774, selectedByScan: true }, calls: [...all.map(host => [3773,host]),...all.map(host=>[3774,host])] });
});
test("explicit configured port remains unprobed", async () => {
  const got = await scan(Option.some(3900), local, ()=>assert.fail("unexpected bind probe"));
  assert.deepEqual(got, { result: { port: 3900, selectedByScan: false }, calls: [] });
});