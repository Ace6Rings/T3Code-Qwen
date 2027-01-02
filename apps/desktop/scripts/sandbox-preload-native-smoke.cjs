// Test-only Electron app main. Pack together with preload.cjs and a minimal package.json;
// run in a disposable runtime and home without debugging ports, GPU, or real user data.
const { app, BrowserWindow, ipcMain, protocol, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const root = process.env.T3_PRELOAD_FIXTURE_ROOT;
if (!root || !path.isAbsolute(root) || !fs.existsSync(path.join(root, "fixture.marker"))) {
  throw new Error("Explicit isolated fixture root required");
}
app.setPath("userData", path.join(root, "profile"));
app.setPath("sessionData", path.join(root, "profile"));
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{ scheme: "t3code", privileges: { standard: true, secure: true } }]);
const endpoints = [{ id: "primary", httpBaseUrl: "http://127.0.0.1:12345/", wsBaseUrl: "ws://127.0.0.1:12345/" }];
const result = { bridge: false, expectedEndpoint: false, sandbox: false, isolation: false, nodeAbsent: false, clerkBridge: false, preloadError: false, unexpectedNetworkRequests: 0 };
const finish = (ok) => {
  fs.writeFileSync(path.join(root, "receipt.json"), JSON.stringify({ ...result, ok }));
  app.exit(ok ? 0 : 1);
};
const timeout = setTimeout(() => finish(false), 15000);
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (_details, callback) => { result.unexpectedNetworkRequests++; callback({ cancel: true }); });
  protocol.handle("t3code", () => new Response("<!doctype html><title>Preload fixture</title>", { headers: { "content-type": "text/html" } }));
  ipcMain.on("desktop:get-local-environment-bootstraps", event => { event.returnValue = endpoints; });
  ipcMain.on("desktop:get-local-environment-enabled", event => { event.returnValue = true; });
  ipcMain.on("desktop:take-legacy-local-storage", event => { event.returnValue = null; });
  ipcMain.on("desktop:get-primary-paste-enabled", event => { event.returnValue = true; });
  ipcMain.handle("desktop:sync-html-fullscreen", () => null);
  const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  const p = w.webContents.getLastWebPreferences();
  result.sandbox = p.sandbox === true;
  result.isolation = p.contextIsolation === true;
  w.webContents.on("preload-error", () => { result.preloadError = true; });
  await w.loadURL("t3code://app/");
  const proof = await w.webContents.executeJavaScript(`(() => ({ bridge: typeof window.desktopBridge === 'object', expectedEndpoint: window.desktopBridge?.getLocalEnvironmentBootstraps()?.[0]?.httpBaseUrl === 'http://127.0.0.1:12345/' && window.desktopBridge?.getLocalEnvironmentEnabled() === true, nodeAbsent: typeof window.require === 'undefined' && typeof window.process === 'undefined', clerkBridge: typeof window.__clerk_internal_electron === 'object' && typeof window.__clerk_internal_electron_passkeys === 'object' }))()`);
  Object.assign(result, proof);
  clearTimeout(timeout);
  finish(result.sandbox && result.isolation && result.bridge && result.expectedEndpoint && result.nodeAbsent && result.clerkBridge && !result.preloadError && result.unexpectedNetworkRequests === 0);
}).catch(() => { clearTimeout(timeout); finish(false); });