# QwenPool portable T3 derivative (source-only qualification)
SPDX-License-Identifier: MIT

This patch is for the desktop branch at a067a868acb8e737b3e7296a2a4c5151cc995ea0.
It does not modify standard T3 behavior when portable mode is not selected.
The desktop source declares 0.1.17; the previously observed unpacked desktop
artifact declares 0.1.18. They are not a proven source/binary pair. This patch
has not been built into a desktop executable and must not be represented as
an update of the existing artifact.

## New isolation contract
Only a packaged Windows release explicitly setting
T3CODE_QWENPOOL_PORTABLE_ROOT may request its own release Electron user-data
directory. T3CODE_DESKTOP_USER_DATA_DIR must exactly match the separately
provisioned root/electron; T3CODE_HOME must match root/t3home. The root must
contain the verified provisioning marker and ordinary canonical directories.
T3CODE_TELEMETRY_ENABLED=false and DO_NOT_TRACK=1 must explicitly be set.
Development mode and non-Windows portable mode are refused. The ordinary
release retains its existing behavior.

The new profile bypasses both legacy Local State and Chromium Local Storage
migration. CLI installation/removal/PATH changes and shim creation are disabled.
The updater is disabled. Desktop login-shell environment discovery is disabled.
The primary backend starts from the separate workspace with an allowlisted
child environment, private provider HOME/USERPROFILE/APPDATA/LOCALAPPDATA/XDG
and OpenCode config, no process environment extension, private temporary files,
and no inherited provider/API key variables. WSL launch/reconcile is disabled;
desktop settings are constrained to local-only, no Tailscale Serve; the primary
backend bind is explicitly 127.0.0.1. Observability export config is not inherited.

These are defensive application path/behavior boundaries, not an operating
system sandbox. Windows provider SDKs, native OS credential stores, dependencies,
filesystem operations requested by an agent, and project directories can still
be outside the portable root. A clean-machine or separately approved OS-account
startup and native provider isolation audit are mandatory before normal use.
Do not run a portable app alongside an existing T3 session or expose it remotely
merely because path tests passed. No global profile/credential migration is
permitted. The current installer remains copy-only until a rebuilt artifact and
contained startup are independently qualified.

## Skills and caller setup
scripts/qwenpool-portable/provision.py creates a fresh private Windows profile
only with explicit --create-profile and --root. It checks canonical path and
native NTFS ACLs, verifies all 19 exact skill/helper assets using pinned
skill-manifest.json, makes separate skills and OpenCode skill roots, and
publishes the new profile by same-volume rename without overwriting. It does
not install a model, create keys, write existing provider settings or start T3.
The optional caller helper resides in workspace/scripts/qwenpool-daily. The
base qwenpool-orchestrator skill received only the independently reviewed
append-only reference to the local text caller.

Caller mode remains separate from provider/desktop provisioning. The parent
must explicitly choose the mode and the owner must start the qualified local
QwenPool gateway, issue a scoped key, grant every exact request and configure
the private helper. No key is bundled or imported, and the child allowlist
does not propagate a host environment key. A future trusted owner setup
mechanism must inject only that exact scoped ephemeral key into the helper
process. No manual VS Code credential sharing or direct Swift fallback.
The default qualified scope is exact qwenpool/swift-iq3 at local loopback 18769,
one active request, 4096 conservative input units, 192 output tokens.
No multi-PC or mobile runtime proof is supplied by this desktop source patch.

## Build and tests
Run node --test scripts/qwenpool-portable/profile.test.mjs and, from that
directory, python -B -E -s -m unittest test_provision. These isolated fixtures
passed 4/4 Node and 3/3 Python. Modified TypeScript modules pass Node syntax
checks. A DesktopUserData integration regression has been added but requires
the complete isolated dependency environment to run.

The repo pins Node 26.15.1 and pnpm 12.26.0, lockfile v9. The observed tool
environment has Node 24.24.0, no npm/corepack/bun/pnpm on PATH. Existing
node_modules links are not a relocatable or independently verified offline
build environment; desktop node_modules is missing. Full typecheck, build,
packaging, desktop/mobile startup, and provider call tests remain unqualified.
A fresh offline installation requires exact official publisher-verified Node
and pnpm, dependency integrity from the frozen lockfile, audited lifecycle
scripts, verified Electron 44.13.3 and electron-builder 26.16.1, and an
independently reconstructed build environment. Do not run automatic dependency
or Electron-runtime downloads without separate approval.
