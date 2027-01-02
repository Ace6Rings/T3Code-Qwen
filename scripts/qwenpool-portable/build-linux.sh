#!/usr/bin/env bash
# SPDX-License-Identifier: MIT; Ace6Rings / AI-assisted build workflow.
# Linux x86-64 source-bundle path; untested on Linux in this qualification.
set -euo pipefail
export PATH=/usr/bin:/bin
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
nodeArchive= pnpmArchive= buildRoot= rustRoot= rustcArchive= cargoArchive= stdArchive= fetch=0 monitor=0 check=0
while (($#)); do
  case "$1" in
    --node-archive) nodeArchive=$2; shift 2;; --pnpm-archive) pnpmArchive=$2; shift 2;; --build-root) buildRoot=$2; shift 2;;
    --fetch-locked) fetch=1; shift;; --check-only) check=1; shift;; --build-monitor) monitor=1; shift;;
    --rust-root) rustRoot=$2; shift 2;; --rustc-archive) rustcArchive=$2; shift 2;; --cargo-archive) cargoArchive=$2; shift 2;; --rust-std-archive) stdArchive=$2; shift 2;;
    *) echo "Unknown build option." >&2; exit 2;;
  esac
done
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || { echo 'Linux x86-64 only; other targets not validated.' >&2; exit 2; }
for tool in realpath sha256sum openssl base64 tar grep; do command -v "$tool" >/dev/null || { echo "Missing system build prerequisite: $tool" >&2; exit 2; }; done
[[ -n $nodeArchive && -n $pnpmArchive && -n $buildRoot ]] || { echo 'Specify verified local --node-archive, --pnpm-archive and separate --build-root.' >&2; exit 2; }
checksha(){ [[ -f $1 && ! -L $1 ]] && [[ $(sha256sum -- "$1" | cut -d' ' -f1) == "$2" ]] || { echo 'Verified artifact digest mismatch.' >&2; exit 1; }; }
checksha "$nodeArchive" 382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae
[[ -f $pnpmArchive && ! -L $pnpmArchive && $(openssl dgst -sha512 -binary "$pnpmArchive" | base64 -w0) == 'MZiMSTkC8buH3EGfkDootc2WvE/5tUzXhrM6hVcCgDWS7WbU7AefjLAp7hEjBw74E88JXglp7d+A0BSbRt91yA==' ]] || { echo 'pnpm lock integrity mismatch.' >&2; exit 1; }
checksha "$repo/pnpm-lock.yaml" 5fde457ebf1aec0a8ffcf6c55d2acedd7e3020fafd1f4b0938a27c5eccfa59ee
root=$(realpath -m -- "$buildRoot"); [[ $root == "$buildRoot" && $root != / && $root != "$repo" && $root != "$repo/"* ]] || { echo 'Use a separate canonical absolute build root.' >&2; exit 1; }
parent=$(dirname -- "$root"); [[ -d $parent && ! -L $parent && $(realpath -e -- "$parent") == "$parent" ]] || { echo 'Existing canonical build parent required.' >&2; exit 1; }
marker=$root/qwenpool-build-root.txt; expected="$repo|5fde457ebf1aec0a8ffcf6c55d2acedd7e3020fafd1f4b0938a27c5eccfa59ee"
if [[ -e $root || -L $root ]]; then
  [[ -d $root && ! -L $root && $(realpath -e -- "$root") == "$root" && -f $marker && ! -L $marker && $(cat -- "$marker") == "$expected" ]] || { echo 'Existing build root must have matching checkout marker.' >&2; exit 1; }
else
  [[ ! -e $repo/node_modules || $check == 1 ]] || { echo 'Use a fresh isolated checkout without existing node_modules.' >&2; exit 1; }
  (umask 077; mkdir -- "$root"; set -o noclobber; printf '%s\n' "$expected" > "$marker")
fi
home=$root/private-home; bin=$root/verified-bin
for d in "$home" "$home/tmp" "$home/config" "$home/data" "$home/cache" "$home/store" "$home/cargo" "$bin"; do
  [[ ! -L $d && $(realpath -m -- "$d") == "$d" ]] || { echo 'Redirected build path.' >&2; exit 1; }
  if [[ ! -e $d ]]; then (umask 077; mkdir -- "$d"); fi
  [[ -d $d && ! -L $d && $(realpath -e -- "$d") == "$d" ]] || exit 1
done
# Extract only the two exact members from publisher/lock-pinned archives; never run their install scripts.
node=$bin/node; pnpm=$bin/pnpm; for x in "$node" "$pnpm"; do [[ ! -L $x ]] || exit 1; done
nodeMember=node-v26.15.1-linux-x64/bin/node; pnpmMember=package/pnpm
if [[ ! -f $node ]]; then (set -o noclobber; tar -xJOf "$nodeArchive" "$nodeMember" > "$node"); chmod u+x "$node"; fi
if [[ ! -f $pnpm ]]; then (set -o noclobber; tar -xzOf "$pnpmArchive" "$pnpmMember" > "$pnpm"); chmod u+x "$pnpm"; fi
[[ $(sha256sum "$node" | cut -d' ' -f1) == $(tar -xJOf "$nodeArchive" "$nodeMember" | sha256sum | cut -d' ' -f1) ]] || exit 1
[[ $(sha256sum "$pnpm" | cut -d' ' -f1) == $(tar -xzOf "$pnpmArchive" "$pnpmMember" | sha256sum | cut -d' ' -f1) ]] || exit 1
npmrc=$home/npmrc; if [[ ! -e $npmrc ]]; then (set -o noclobber; : > "$npmrc"); fi; [[ -f $npmrc && ! -L $npmrc && ! -s $npmrc ]] || exit 1
baseenv=("PATH=$bin:$repo/node_modules/.bin:/usr/bin:/bin" "HOME=$home" "USERPROFILE=$home" "TMPDIR=$home/tmp" "XDG_CONFIG_HOME=$home/config" "XDG_DATA_HOME=$home/data" "XDG_CACHE_HOME=$home/cache" "PNPM_HOME=$home" "NPM_CONFIG_USERCONFIG=$npmrc" "NPM_CONFIG_GLOBALCONFIG=$npmrc" "NPM_CONFIG_REGISTRY=https://registry.npmjs.org/" "NPM_CONFIG_IGNORE_SCRIPTS=true" "NPM_CONFIG_OFFLINE=true" "CI=true" "APP_VERSION=0.1.17" "T3CODE_TELEMETRY_ENABLED=false" "DO_NOT_TRACK=1")
run(){ env -i "${baseenv[@]}" "$@"; }
[[ $(run "$node" --version) == v26.15.1 && $(run "$pnpm" --version) == 12.26.0 ]] || { echo 'Version mismatch'; exit 1; }
if (( monitor )); then
  [[ -n $rustRoot && -n $rustcArchive && -n $cargoArchive && -n $stdArchive ]] || { echo 'Explicit verified Rust component archives and private extracted root required.' >&2; exit 2; }
  checksha "$rustcArchive" e4b015cbd2cc8abd44ab79e97f813e9f6053069ef1cb3093829d2f25e1a6baed; checksha "$cargoArchive" 3e345d27736d3fd84da125f6d9023c493bceaa3a8a6d5007cb3988a28fbca20e; checksha "$stdArchive" 6114df92459b012144a6cdefd7779549344a115cb145d55541a51cba7719b3b4
  rustc=$rustRoot/bin/rustc; cargo=$rustRoot/bin/cargo; [[ -f $rustc && -f $cargo && ! -L $rustc && ! -L $cargo ]] || exit 1
  [[ $(sha256sum "$rustc"|cut -d' ' -f1) == $(tar -xJOf "$rustcArchive" rustc-1.101.0-x86_64-unknown-linux-gnu/rustc/bin/rustc|sha256sum|cut -d' ' -f1) ]] || exit 1
  [[ $(sha256sum "$cargo"|cut -d' ' -f1) == $(tar -xJOf "$cargoArchive" cargo-1.101.0-x86_64-unknown-linux-gnu/cargo/bin/cargo|sha256sum|cut -d' ' -f1) ]] || exit 1
  checksha "$repo/native/resource-monitor/Cargo.lock" 82c323cfc144216e0b8994f9a642b4a98c0a8e151f01ffd2c65d3125b7f0c9c6
  [[ $(run "$rustc" --version) == 'rustc 1.101.0 '* && $(run "$cargo" --version) == 'cargo 1.101.0 '* ]] || exit 1; command -v cc >/dev/null || { echo 'Trusted system C compiler/linker prerequisite missing.' >&2; exit 1; }
fi
echo 'Verified pinned tool archive members, versions and lock. No global install or model launch.'; (( check )) && exit 0
installMarker=$root/qwenpool-install-started.txt
if [[ -e $installMarker || -L $installMarker ]]; then [[ -f $installMarker && ! -L $installMarker && $(cat -- "$installMarker") == "$expected" ]] || exit 1
else
  [[ ! -e $repo/node_modules && ! -L $repo/node_modules ]] || { echo 'First build requires a clean checkout without node_modules.' >&2; exit 1; }
  (umask 077; set -o noclobber; printf '%s\n' "$expected" > "$installMarker")
fi
cd "$repo"; installArgs=(--filter '@t3tools/desktop...' --filter 't3...' --filter '@t3tools/monorepo' --filter '@t3tools/scripts...' install --frozen-lockfile --ignore-scripts --store-dir "$home/store" --package-import-method=copy)
if (( fetch )); then env -i "${baseenv[@]}" NPM_CONFIG_OFFLINE=false "$pnpm" "${installArgs[@]}"; else run "$pnpm" "${installArgs[@]}" --offline; fi
run "$node" "$repo/node_modules/vite-plus/bin/vp" run --filter @t3tools/desktop build:bundle
run "$node" "$repo/apps/desktop/scripts/check-main-preload.mjs"
run "$node" --test "$repo/apps/desktop/scripts/check-backend-port.mjs"
if (( monitor )); then rustenv=("${baseenv[@]}" "PATH=$rustRoot/bin:/usr/bin:/bin" "CARGO_HOME=$home/cargo" "CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse" "RUSTC=$rustc" "CARGO_TARGET_DIR=$repo/native/resource-monitor/target"); if (( fetch )); then env -i "${rustenv[@]}" "$cargo" fetch --locked --target x86_64-unknown-linux-gnu --manifest-path native/resource-monitor/Cargo.toml; fi; env -i "${rustenv[@]}" CARGO_NET_OFFLINE=true "$cargo" build --offline --locked --release --target x86_64-unknown-linux-gnu --manifest-path native/resource-monitor/Cargo.toml; fi
checksha "$repo/pnpm-lock.yaml" 5fde457ebf1aec0a8ffcf6c55d2acedd7e3020fafd1f4b0938a27c5eccfa59ee; echo 'Source bundle built. No Electron installer or model/provider launched. Linux runtime is not qualified.'