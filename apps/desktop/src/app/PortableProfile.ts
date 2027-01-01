/* SPDX-License-Identifier: MIT
 * Ace6Rings, AI-assisted derivative. Portable QwenPool profile, source-only pilot.
 * This is path separation, NOT an operating-system sandbox.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export interface PortableProfile {
  readonly root: string;
  readonly electron: string;
  readonly appData: string;
  readonly localAppData: string;
  readonly t3Home: string;
  readonly providerHome: string;
  readonly workspace: string;
  readonly skills: string;
  readonly opencode: string;
  readonly xdgConfig: string;
  readonly xdgData: string;
  readonly xdgCache: string;
  readonly temp: string;
  readonly bin: string;
}

const windowsAbsolute = /^[A-Za-z]:[\\/]/;
const sameWindowsPath = (a: string, b: string) =>
  path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
const isCanonicalWindowsPath = (value: string) =>
  windowsAbsolute.test(value) &&
  !value.split(/[\\/]/).some((part) => part === "." || part === "..") &&
  !value.includes("\0") && !value.slice(2).includes(":") &&
  sameWindowsPath(value, path.win32.resolve(value));

// Pure deterministic layout. No fallback to global HOME or appData.
export function resolvePortableProfile(input: {
  root: string;
  userData: string | undefined;
  t3Home: string | undefined;
  isPackaged: boolean;
  isDevelopment: boolean;
  platform: NodeJS.Platform;
  telemetryEnabled: string | undefined;
  doNotTrack: string | undefined;
}): PortableProfile {
  if (!input.isPackaged || input.isDevelopment || input.platform !== "win32" ||
      !isCanonicalWindowsPath(input.root) || input.telemetryEnabled !== "false" || input.doNotTrack !== "1") {
    throw new Error("Portable mode requires a packaged Windows build, canonical local root and explicit telemetry opt-out.");
  }
  const root = path.win32.normalize(input.root);
  if (sameWindowsPath(root, path.win32.parse(root).root)) {
    throw new Error("Portable mode cannot use the drive root.");
  }
  const sub = (name: string) => path.win32.join(root, name);
  const layout: PortableProfile = {
    root, electron: sub("electron"), appData: sub("appdata"),
    localAppData: sub("localappdata"), t3Home: sub("t3home"),
    providerHome: sub("provider-home"), workspace: sub("workspace"), skills: sub("skills"),
    opencode: sub("opencode"), xdgConfig: sub("xdg-config"), xdgData: sub("xdg-data"),
    xdgCache: sub("xdg-cache"), temp: sub("temp"), bin: sub("bin"),
  };
  if (input.userData === undefined || input.t3Home === undefined ||
      !isCanonicalWindowsPath(input.userData) || !isCanonicalWindowsPath(input.t3Home) ||
      !sameWindowsPath(input.userData, layout.electron) ||
      !sameWindowsPath(input.t3Home, layout.t3Home)) {
    throw new Error("Portable Electron and server profile must match the explicit portable root.");
  }
  return layout;
}

// Installer provisions the paths and validates owner-private Windows ACLs.
// This read-only second gate rejects links/redirects and incomplete roots.
export function verifyPortableProfile(layout: PortableProfile): void {
  for (const directory of Object.values(layout)) {
    const info = fs.lstatSync(directory);
    if (!info.isDirectory() || info.isSymbolicLink() ||
        !sameWindowsPath(fs.realpathSync.native(directory), directory)) {
      throw new Error("Portable profile directory is missing or redirected.");
    }
  }
  const marker = path.win32.join(layout.root, "qwenpool-portable-layout.json");
  const info = fs.lstatSync(marker);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 128 ||
      fs.readFileSync(marker, "utf8") !== '{"schema":1,"mode":"qwenpool-portable"}\n') {
    throw new Error("Portable profile provisioning marker is invalid.");
  }
}

// Do not extend the native server child environment from the host. This
// excludes inherited bearer/API variables and user login-shell discovery.
// The approved owner may later configure a provider inside this private scope.
export function portableBackendEnvironment(
  layout: PortableProfile,
  host: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const systemRoot = Object.entries(host).find(([k]) => k.toLowerCase() === "systemroot")?.[1];
  if (typeof systemRoot !== "string" || !isCanonicalWindowsPath(systemRoot)) {
    throw new Error("Portable mode requires an explicit Windows system root.");
  }
  const system32 = path.win32.join(systemRoot, "System32");
  const home = layout.providerHome;
  const homeParsed = path.win32.parse(home);
  return {
    SystemRoot: systemRoot, WINDIR: systemRoot,
    ComSpec: path.win32.join(system32, "cmd.exe"),
    PATH: [layout.bin, system32, systemRoot].join(";"),
    PATHEXT: ".COM;.EXE;.BAT;.CMD",
    HOME: home, USERPROFILE: home, HOMEDRIVE: homeParsed.root.slice(0, 2),
    HOMEPATH: home.slice(2),
    APPDATA: layout.appData, LOCALAPPDATA: layout.localAppData,
    XDG_CONFIG_HOME: layout.xdgConfig, XDG_DATA_HOME: layout.xdgData,
    XDG_CACHE_HOME: layout.xdgCache, OPENCODE_CONFIG_DIR: layout.opencode,
    CODEX_HOME: path.win32.join(home, ".codex"),
    CLAUDE_CONFIG_DIR: path.win32.join(home, ".claude"),
    GEMINI_CLI_HOME: home,
    TEMP: layout.temp, TMP: layout.temp,
    T3CODE_HOME: layout.t3Home, T3CODE_QWENPOOL_PORTABLE_ROOT: layout.root,
    T3CODE_TELEMETRY_ENABLED: "false", DO_NOT_TRACK: "1",
    T3CODE_DISABLE_AUTO_UPDATE: "1",
  };
}
