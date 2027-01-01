# Build the QwenPool T3 derivative from a shell

Use a fresh trusted isolated checkout and an owner-only private build parent/cache. Do not share writable toolchain or cache directories. These entrypoints build web/server/desktop **source bundles**, not an automatically installed or launched application. Windows has an actual tested source-bundle and portable-package history; the new Windows prerequisite CheckOnly was verified with the exact native toolchain. The Linux x86-64 CheckOnly passed on a native Linux host with exact pinned archives and the privacy-modified lock; five negative fixtures confirmed refusal without invalid path writes. Full Linux dependency installation, source bundle build, runtime and installer remain unqualified.

## Verified prerequisites

- Node.js **26.15.1**, from the [official release](https://nodejs.org/en/blog/release/v26.15.1). Check the signed SHASUMS manifest; the Windows x64 ZIP SHA-256 is `d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e`, Linux x64 tar.xz `382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae`.
- Native pnpm **12.26.0**, from the official npm registry package `@pnpm/exe.win32-x64` or `@pnpm/exe.linux-x64`. Verify the exact SHA-512 integrity in `pnpm-lock.yaml`; Windows checks the extracted executable digest, Linux derives the executable from the verified package archive. Do not execute an unverified downloader. Native pnpm is checksum-pinned but may not have an OS signature.
- Windows: PowerShell **7+** from Microsoft. Scripts do not install the shell or modify execution policy. Optional Rust monitor build needs verified Rust/Cargo **1.101.0 x86_64-pc-windows-msvc**, Microsoft-signed MSVC x64 compiler/linker, and Windows SDK (tested 10.0.26100.0). The Microsoft shared installer may need admin servicing; do not install it automatically.
- Linux: trusted OS tools (`bash`, `tar`, `openssl`, `sha256sum`, `realpath`, GCC/linker for optional monitor); optional private Rust **1.101.0 x86_64-unknown-linux-gnu** components from the dated official Rust manifest. The script checks exact archive hashes and compiler/Cargo executable members. Extract all manifest-declared standard-library/compiler files into the private Rust root without running arbitrary installer scripts. Keep that root immutable.

The scripts use a separate build root, an empty private npm config and no inherited provider/API keys; the default is offline. The first dependency fetch, if required, is an explicit choice and uses the frozen lock and disabled lifecycle scripts. An unavailable cached package causes a failure, not an unpinned fallback. Keep the pinned tool binaries and private cache outside the checkout. The build root must be a fresh child of an existing canonical directory or a matching checkout-owned marked root; redirected paths are refused. CheckOnly creates that marker and the private cache directories but does not authorize a first build into a checkout with existing node_modules. An independent first-install marker is created only before a clean first build. No telemetry/analytics activation, remote providers or model loading is part of any source build.

## Windows (PowerShell 7, or CMD wrapper)

From the fresh checkout, replace the example paths with your verified private tool locations:

```powershell
pwsh -NoProfile -File .\scripts\qwenpool-portable\build-windows.ps1 -NodeExe C:\Verified\node.exe -PnpmExe C:\Verified\pnpm.exe -BuildRoot C:\PrivateBuild\QwenT3 -CheckOnly
```

Remove `-CheckOnly` to build. Supply `-FetchLockedDependencies` only when you explicitly want a registry fetch into the private cache. Offline builds need the existing validated dependency store. The CMD wrapper forwards the same arguments to verified PowerShell 7. For the optional monitor, add `-BuildNativeMonitor -RustcExe ... -CargoExe ... -MsvcRoot ... -WindowsSdkRoot ... -WindowsSdkVersion 10.0.26100.0`; the monitor compile then uses `cargo build --offline --locked --release --target x86_64-pc-windows-msvc`. Use the corresponding signed Microsoft toolset/standard library, not an arbitrary linker.

## Linux (x86-64, Bash)

```bash
bash scripts/qwenpool-portable/build-linux.sh \
  --node-archive /verified/node-v26.15.1-linux-x64.tar.xz \
  --pnpm-archive /verified/pnpm-exe-linux-x64-12.26.0.tgz \
  --build-root /private-build/qwent3 --check-only
```

Remove `--check-only` to build; `--fetch-locked` is optional explicit registry access. For optional native monitor add `--build-monitor --rust-root /verified/private-rust --rustc-archive ... --cargo-archive ... --rust-std-archive ...`. The target is fixed to `x86_64-unknown-linux-gnu`; unsupported platforms fail rather than substitute a build. Linux prerequisite checks are qualified; the complete Linux source build remains untested. This is not an AppImage/installer release recipe.

## Outputs and qualification

The build runs the exact reviewed `vite-plus` desktop bundle task, producing `apps/web/dist`, `apps/server/dist` and `apps/desktop/dist-electron` plus optional native monitor target. Keep generated files outside Git. The frozen-stage packaging scripts reproduce specific qualified Windows checkpoints only; portable distributable assembly and unsigned Electron runtime checks are separate from source build. They do not launch a model, installed app or Electron UI. Do not infer a signed commercial release from a successful source bundle.

For the current owner-only Windows candidate, use the verified profile provisioner and plan-only launcher. The explicit `EnableLocalCaller` option defaults off and is qualified only for native UI/IPC with mock transport. Current real model admission, full desktop startup and OS credential isolation remain separate gates. The source companion and Workbench fixture are not live mobile/remote access.