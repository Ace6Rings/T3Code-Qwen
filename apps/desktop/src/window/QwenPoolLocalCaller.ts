// SPDX-License-Identifier: MIT; Ace6Rings, AI-assisted local-only native opt-in.
import * as Electron from "electron";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { isNativeLocalCallerOptedIn } from "./QwenPoolLocalCallerGate.ts";
function qualificationDigest(): string | undefined {
  try {
    return createHash("sha256").update(fs.readFileSync(path.join(Electron.app.getAppPath(), "apps/desktop/prod-resources/qwenpool-native-qualification.json"))).digest("hex");
  } catch { return undefined; }
}
export function localCallerAvailable(portable: boolean): boolean {
  return isNativeLocalCallerOptedIn({ portable, packaged: Electron.app.isPackaged, platform: process.platform,
    optIn: process.env.T3CODE_QWENPOOL_LOCAL_CALLER_OPT_IN, qualificationSha: qualificationDigest() });
}
let ownerOptInPending = false;
export async function openQwenPoolLocalCallerFromNativeMenu(portable: boolean, ownerOptIn: boolean, bundledFrontend: () => boolean): Promise<boolean> {
  if (ownerOptInPending || !localCallerAvailable(portable) || ownerOptIn !== true || bundledFrontend() !== true) return false;
  const parent = Electron.BrowserWindow.getFocusedWindow();
  if (!parent || parent.isDestroyed() || parent.webContents.isDestroyed()) return false;
  const contents = parent.webContents, frame = contents.mainFrame, actual = contents.getURL();
  let stale = false;
  const invalidate = () => { stale = true; };
  const current = () => {
    try {
      const origin = new URL(actual);
      return !stale && localCallerAvailable(portable) && bundledFrontend() === true && !parent.isDestroyed() &&
        !contents.isDestroyed() && !frame.detached && contents.mainFrame === frame && frame.url === actual && contents.getURL() === actual &&
        origin.protocol === "t3code:" && origin.hostname === "app" && !origin.port && !origin.username && !origin.password;
    } catch { return false; }
  };
  ownerOptInPending = true;
  try {
    contents.on("will-navigate", invalidate);
    contents.on("did-start-navigation", invalidate);
    contents.on("did-navigate-in-page", invalidate);
    contents.on("render-process-gone", invalidate);
    contents.on("destroyed", invalidate);
    if (!current()) return false;
    const approval = await Electron.dialog.showMessageBox(parent, {
      type: "warning", title: "Enable experimental local QwenPool caller", message: "Local-only scoped caller",
      detail: "Native review and IPC were qualified with synthetic credentials and mock transport only. Real coordinator admission and complete desktop/provider isolation remain unqualified. No key or task is imported automatically. You must separately import a scoped key from your local owner interface, review each exact task, obtain host admission and independently reconcile the ledger. No cloud, remote, file upload or automatic retry.",
      buttons: ["Cancel", "Enable for this session"], defaultId: 0, cancelId: 0, noLink: true,
    });
    if (approval.response !== 1 || !current()) return false;
    const file = path.join(Electron.app.getAppPath(), "apps/desktop/prod-resources/qwenpool-native/controller.cjs");
    if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== "da9ebd89a8313b87cd686225003797c04444573240bf1c51e8ba645a85240887") return false;
    const controller = createRequire(file)(file) as { openLocalCaller: (input: { electron: typeof Electron; parent: Electron.BrowserWindow; qualified: boolean; ownerOptIn: boolean }) => boolean };
    return current() && controller.openLocalCaller({ electron: Electron, parent, qualified: true, ownerOptIn: true });
  } catch { return false; }
  finally {
    ownerOptInPending = false;
    try { contents.removeListener("will-navigate", invalidate); } catch {}
    try { contents.removeListener("did-start-navigation", invalidate); } catch {}
    try { contents.removeListener("did-navigate-in-page", invalidate); } catch {}
    try { contents.removeListener("render-process-gone", invalidate); } catch {}
    try { contents.removeListener("destroyed", invalidate); } catch {}
  }
}