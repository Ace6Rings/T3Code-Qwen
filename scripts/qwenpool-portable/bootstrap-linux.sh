#!/usr/bin/env bash
# SPDX-License-Identifier: MIT; Ace6Rings / AI-assisted build workflow.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
work="$repo.local-build"; archiveDir=; fetch=0; check=0
die(){ printf '%s\n' "$*" >&2; exit 1; }
while (($#)); do
 case "$1" in
  --work-dir) (($#>=2)) || die 'Missing --work-dir value'; work=$2; shift 2;;
  --tool-archive-dir) (($#>=2)) || die 'Missing --tool-archive-dir value'; archiveDir=$2; shift 2;;
  --fetch) fetch=1; shift;;
  --help|-h) printf '%s\n' 'Usage: bash build.sh [--fetch] [--check-only] [--work-dir <absolute-path>] [--tool-archive-dir <archive-directory>]. Default offline. Source bundles only.'; exit 0;;
  --check-only) check=1; shift;;
  *) die "Unknown bootstrap option: $1";;
 esac
done
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || die 'Linux x86-64 only; other platforms are not qualified.'
for t in realpath sha256sum openssl base64 cut mkdir dirname mv stat; do command -v "$t" >/dev/null || die "Missing prerequisite: $t"; done
lock=5fde457ebf1aec0a8ffcf6c55d2acedd7e3020fafd1f4b0938a27c5eccfa59ee
sha(){ sha256sum -- "$1" | cut -d' ' -f1; }
ordinary(){ [[ -f $1 && ! -L $1 ]] || die "Non-ordinary file refused: $(basename -- "$1")"; }
ordinary "$repo/pnpm-lock.yaml"
[[ $(sha "$repo/pnpm-lock.yaml") == "$lock" ]] || die 'Frozen lock changed; requalify bootstrap before use.'
root=$(realpath -m -- "$work")
[[ $root == "$work" && $root == /* && $root != / && $root != "$repo" && $root != "$repo/"* && $repo != "$root/"* ]] || die 'Supply a separate canonical absolute work directory.'
privateDir(){
 local d=$1
 [[ $(realpath -m -- "$d") == "$d" && ! -L $d ]] || die 'Redirected directory refused.'
 [[ -d $d ]] || mkdir -- "$d"
 [[ -d $d && ! -L $d && $(realpath -e -- "$d") == "$d" && $(stat -c %u -- "$d") == "$(id -u)" && $(stat -c %a -- "$d") == 700 ]] || die 'Work directory must be owner-private (0700). Use a fresh directory.'
}
parent=$(dirname -- "$root"); [[ -d $parent && $(realpath -e -- "$parent") == "$parent" ]] || die 'Existing canonical parent required.'
marker="$root/bootstrap-owner.txt"; expected="$repo|$lock"
if [[ -e $root || -L $root ]]; then
 privateDir "$root"; ordinary "$marker"
 [[ $(cat -- "$marker") == "$expected" ]] || die 'Existing work directory has another checkout marker.'
else
 privateDir "$root"; (set -o noclobber; printf '%s\n' "$expected" > "$marker")
fi
cache="$root/tools"; privateDir "$cache"
if [[ -n $archiveDir ]]; then
 archiveDir=$(realpath -e -- "$archiveDir")
 [[ -d $archiveDir && ! -L $archiveDir ]] || die 'External archive directory unavailable.'
else archiveDir=$cache; fi
nodeName=node-v26.15.1-linux-x64.tar.xz
pnpmName=pnpm-exe-linux-x64-12.26.0.tgz
nodeSha=382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae
pnpmIntegrity=MZiMSTkC8buH3EGfkDootc2WvE/5tUzXhrM6hVcCgDWS7WbU7AefjLAp7hEjBw74E88JXglp7d+A0BSbRt91yA==
digest(){
 local f=$1 kind=$2 expected=$3
 ordinary "$f"
 if [[ $kind == sha256 ]]; then [[ $(sha "$f") == "$expected" ]]; else [[ $(openssl dgst -sha512 -binary "$f" | base64 -w0) == "$expected" ]]; fi
}
archive(){
 local name=$1 url=$2 kind=$3 expected=$4 file="$archiveDir/$1" part=
 if [[ ! -e $file && ! -L $file ]]; then
  ((fetch)) || die "Missing $name. Re-run with --fetch or provide --tool-archive-dir."
  [[ $archiveDir == "$cache" ]] || die 'External archive directory is read-only; supply missing archive or omit --tool-archive-dir.'
  command -v curl >/dev/null || die 'Install trusted OS curl before using --fetch.'
  part=$(mktemp -- "$cache/.download-XXXXXXXX")
  trap '[[ -z ${part:-} ]] || rm -f -- "$part"' EXIT
  curl --disable --fail --silent --show-error --location --connect-timeout 15 --max-time 180 --proto '=https' --proto-redir '=https' --output "$part" "$url" || die "Download failed: $name"
  digest "$part" "$kind" "$expected" || die "Downloaded digest mismatch: $name"
  (set -o noclobber; cat -- "$part" > "$file") || die 'Archive already exists; verify manually.'
  rm -- "$part"; part=; trap - EXIT
 fi
 digest "$file" "$kind" "$expected" || die "Pinned archive digest mismatch: $name"
 printf '%s\n' "$file"
}
nodeArchive=$(archive "$nodeName" 'https://nodejs.org/dist/v26.15.1/node-v26.15.1-linux-x64.tar.xz' sha256 "$nodeSha")
pnpmArchive=$(archive "$pnpmName" 'https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.26.0.tgz' sha512 "$pnpmIntegrity")
args=(--node-archive "$nodeArchive" --pnpm-archive "$pnpmArchive" --build-root "$root/source")
if ((check)); then args+=(--check-only); elif ((fetch)); then args+=(--fetch-locked); fi
bash "$repo/scripts/qwenpool-portable/build-linux.sh" "${args[@]}"
if ((!check)); then
 for d in apps/web/dist apps/server/dist apps/desktop/dist-electron; do
  [[ -d "$repo/$d" && -n $(find "$repo/$d" -type f -print -quit) ]] || die "Expected output missing or empty: $d"
 done
 commit=null; dirty=null; untracked=null
 if command -v git >/dev/null && git -C "$repo" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  commit=$(git -C "$repo" rev-parse HEAD); [[ $commit =~ ^[0-9a-f]{40}$ ]] || die 'Unexpected Git revision.'
  commit="\"$commit\""
  state=$(git -C "$repo" status --porcelain --untracked-files=no); if [[ -n $state ]]; then dirty=true; else dirty=false; fi
  extra=$(git -C "$repo" ls-files --others --exclude-standard); if [[ -n $extra ]]; then untracked=true; else untracked=false; fi
 fi
 critical=()
 for rel in apps/web/dist/index.html apps/server/dist/bin.mjs apps/desktop/dist-electron/main.cjs apps/desktop/dist-electron/preload.cjs; do
  ordinary "$repo/$rel"; [[ $(realpath -e -- "$repo/$rel") == "$repo/$rel" ]] || die 'Redirected source build output refused.'
  digest=$(sha "$repo/$rel")
  critical+=("$digest")
 done
 receipt="$root/source-build-$(date -u +%Y%m%dT%H%M%S)-$$.json"
 (set -o noclobber; printf '{"schema":1,"status":"source-bundle-only","runtime_qualified":false,"node":"26.15.1","pnpm":"12.26.0","lock_sha256":"%s","source_commit":%s,"tracked_dirty":%s,"untracked_present":%s,"outputs":["apps/web/dist","apps/server/dist","apps/desktop/dist-electron"],"critical_files":[{"path":"apps/web/dist/index.html","sha256":"%s"},{"path":"apps/server/dist/bin.mjs","sha256":"%s"},{"path":"apps/desktop/dist-electron/main.cjs","sha256":"%s"},{"path":"apps/desktop/dist-electron/preload.cjs","sha256":"%s"}]}\n' "$lock" "$commit" "$dirty" "$untracked" "${critical[@]}" > "$receipt")
 printf 'Verified source bundle directories. Build receipt: %s\n' "$receipt"
fi
printf '%s\n' 'No app, model, provider or installer launched. Packaged runtime remains a separate qualification.'
