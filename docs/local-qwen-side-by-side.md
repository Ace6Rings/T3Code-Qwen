# Local worker derivative: side-by-side pilot

This is a test fork of the official `v0.1.18` tag at `54edf6af83e72fefa86c2977afdd762b9075101c`. It does not change the default provider, remove permissions, configure remote services, or install/update the original application. See [local pilot](local-qwen-pilot.md) for the opt-in settings and metrics semantics.

## Branch contract

- `main`: shared backend-neutral exact-model deferred tool schema and deterministic title settings; optional numeric timing event pipeline, off by default. It never infers speed from displayed text.
- `swift-rdna2`: descendant of `main`, adds the AMD/PolyStrata pilot notes and optional adapter for native timings; no forced engine flags.
- `basalt-blackwell`: descendant of `main`, adds the NVIDIA/Basalt pilot notes and [opt-in Linux CUDA profile](local-qwen-backend.md); native decoder rate stays unavailable until that engine's own documented output is independently validated.

Commit IDs and source hashes, not moving branch names, define any benchmark arm. Do not copy production profiles, secrets, agent sessions or user repositories into a pilot.

## Reproduce the browser application, not an installer

Official source requires Node `26.15.1` and pnpm `12.26.0`. Download both from their official publishers, verify the Node signed release manifest and npm package integrity/signature (including any native pnpm executable), and use a dedicated tool directory. Install the unchanged lockfile with only the official npm registry, no user npm configuration, no inherited credentials, and no lifecycle/pnpmfile scripts:

```sh
pnpm --filter t3... --filter @t3tools/web... --filter @t3tools/monorepo install --frozen-lockfile --ignore-scripts --ignore-pnpmfile
```

Build in a credential-free, offline environment from the root of the exact checkout (do not supply `.env` or `.env.local`):

```sh
pnpm --filter @t3tools/web exec vp build
pnpm --filter t3 exec vp pack
node scripts/local-pilot-assemble.mjs
```

The last command copies the built web application to `apps/server/dist/client` with exactly the upstream six development icon overrides. The direct `vp pack` path avoids unrelated build-exe script dependencies absent from the filtered install. It refuses to overwrite an existing client directory. If a required native dependency cannot be loaded or the build wants to fetch another artifact, stop and review it rather than re-enable every lifecycle script. Each platform must use native dependencies for its own OS/architecture; do not transfer Linux `node_modules` to Windows. The server, web bundle and CLI are actual T3 source targets, not a mock UI.

## Profile isolation

Use a new dedicated local-only pilot project and browser profile, on a distinct loopback port. Run the trusted OpenCode 2.7 binary by absolute path, with an empty pilot OpenCode config and dedicated XDG config/data/cache/state; configure _only_ the explicitly approved local model and tool permissions. No cloud provider keys, model fallback, browser import, remote MCP or sign-in. Keep the existing installed model/runtime untouched. Set `HOME`/`USERPROFILE` and `APPDATA`/`LOCALAPPDATA` appropriately for the pilot child process where supported; do not change global environment or the original app's profile. Do not supply `OPENCODE_CONFIG_CONTENT` from the original process.

Linux/macOS shell example (Linux is the tested build target, not a claim of macOS validation):

```sh
# Run in a new private pilot directory; absolute paths are illustrative.
export T3CODE_HOME=/absolute/pilot/t3
export XDG_CONFIG_HOME=/absolute/pilot/xdg-config
export XDG_DATA_HOME=/absolute/pilot/xdg-data
export XDG_CACHE_HOME=/absolute/pilot/xdg-cache
export XDG_STATE_HOME=/absolute/pilot/xdg-state
export OPENCODE_CONFIG_DIR=/absolute/pilot/opencode
export DO_NOT_TRACK=1 T3CODE_TELEMETRY_ENABLED=false T3CODE_LAN=false
export T3CODE_TAILSCALE_SERVE=false T3CODE_LOG_WS_EVENTS=false
node /absolute/derivative/apps/server/dist/bin.mjs serve --host 127.0.0.1 --port 58331 --base-dir "$T3CODE_HOME" --no-browser
```

Windows PowerShell equivalent, in a dedicated pilot process (use verified absolute `node.exe` and `opencode.exe` paths):

```powershell
$pilot = 'C:\T3LocalPilot' # replace with an approved new path
$env:T3CODE_HOME = Join-Path $pilot 't3'
$env:XDG_CONFIG_HOME = Join-Path $pilot 'xdg-config'
$env:XDG_DATA_HOME = Join-Path $pilot 'xdg-data'
$env:XDG_CACHE_HOME = Join-Path $pilot 'xdg-cache'
$env:XDG_STATE_HOME = Join-Path $pilot 'xdg-state'
$env:OPENCODE_CONFIG_DIR = Join-Path $pilot 'opencode'
$env:DO_NOT_TRACK = '1'
$env:T3CODE_TELEMETRY_ENABLED = 'false'
$env:T3CODE_LAN = 'false'
$env:T3CODE_TAILSCALE_SERVE = 'false'
$env:T3CODE_LOG_WS_EVENTS = 'false'
& 'C:\verified-tools\node.exe' 'C:\derivative\apps\server\dist\bin.mjs' serve --host 127.0.0.1 --port 58331 --base-dir $env:T3CODE_HOME --no-browser
```

`serve` prints pairing details; keep them private, use a separate browser profile and `http://127.0.0.1:58331`. Check that the listener is actually loopback-only and that no outside connection occurs. Only enable OpenCode with the pilot config, and leave its Server URL empty for T3-owned runtime; do not point at an existing OpenCode service from the normal profile. The app creates a separate password for the owned server. Set an exact local provider/model identifier for each opt-in one at a time. Stop via the pilot process, not via service uninstall or a global task kill.

## Native desktop packaging: not the initial side-by-side method

The official scripts use Electron 44.13.3/electron-builder 26.16.1, native locked Rust helpers, and upstream desktop packaging (`node scripts/build-desktop-artifact.ts --platform linux --target AppImage --arch x64`; `--platform win --target nsis --arch x64`). Those require separate verified native dependencies/tools and packaging validation. In upstream production Electron, `T3CODE_DESKTOP_USER_DATA_DIR` applies only in development; normal production selects `t3code-v2` and may migrate legacy Windows Chromium Local State. Running an unchanged installer or package can therefore collide with an existing installation even if `T3CODE_HOME` is separate. Before a native derivative, deliberately change app/product ID, production userData namespace and installer identity, remove official update destinations, disable auto update, and test installation and rollback in a disposable host. The browser-app pilot avoids those production integration paths.

## Matched acceptance

Same synthetic private fixture and expected code output/tests on both hosts; exact Qwen weights/quant/checksum, OpenCode version, prompt, context, reasoning, one resident inference session, approvals and tool allowlists. Alternate upstream behavior vs shared patch one feature at a time, 3 runs each if feasible. Report accepted task elapsed, actual test pass and retry count, initial prompt tokens/cache hit, prefill/TTFT, decode tok/s (native measured or unavailable), peak RAM/VRAM and foreground responsiveness. Do not attribute Windows/Linux/GPU differences to the harness. Once shared behavior passes, compare engine-specific profiles separately. Stop on unauthorized tool execution, lost capabilities, cloud access, incorrect result or memory floor violation.
