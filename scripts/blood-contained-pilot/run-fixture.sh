#!/bin/bash
set -euo pipefail
# Parent supplies exact archive and a new empty private scratch directory.
[[ $# -eq 2 ]] || { echo "Usage: run-fixture.sh VERIFIED_ARCHIVE NEW_EMPTY_PRIVATE_ROOT" >&2; exit 2; }
ARCHIVE="$1"; ROOT="$(realpath -e "$2")"
[[ -d "$ROOT" && ! -L "$2" && $(stat -c %a "$ROOT") = 700 && $(stat -c %u "$ROOT") = $(id -u) ]]
HERE="$(cd "$(dirname "$0")" && pwd -P)"
python3 -I -B "$HERE/prepare_archive.py" "$ARCHIVE" "$ROOT"
mkdir -m700 "$ROOT/sandbox-root"
compiler="$ROOT/compiler"; jail="$ROOT/sandbox-root"; outer_net=$(readlink /proc/self/ns/net)
export compiler jail outer_net
[[ $(sha256sum "$compiler/blood"|cut -d' ' -f1) = 988ce52183d0709b86602a9cc49d8a83282b25a636c196c384806868568cba10 ]]
timeout --signal=TERM --kill-after=2 120 unshare --user --map-root-user --net --mount --pid --fork --kill-child -- /bin/bash -euc '
 mount --make-rprivate /
 test "$(readlink /proc/self/ns/net)" != "$outer_net"
 mount -t tmpfs -o size=768m,nosuid,nodev tmpfs "$jail"
 mkdir -p "$jail/usr/lib" "$jail/usr/lib64" "$jail/proc" "$jail/dev" "$jail/tmp" "$jail/work" "$jail/cache" "$jail/compiler" "$jail/bin"
 for p in /usr/lib /usr/lib64; do mount --bind "$p" "$jail$p";mount -o remount,bind,ro,nosuid,nodev "$jail$p";done
 ln -s usr/lib "$jail/lib";ln -s usr/lib64 "$jail/lib64"
 touch "$jail/setpriv" "$jail/bin/sh" "$jail/dev/null" "$jail/dev/urandom"
 mount --bind /usr/bin/setpriv "$jail/setpriv";mount -o remount,bind,ro,nosuid,nodev "$jail/setpriv"
 mount --bind /bin/dash "$jail/bin/sh";mount -o remount,bind,ro,nosuid,nodev "$jail/bin/sh"
 mount --bind /dev/null "$jail/dev/null";mount --bind /dev/urandom "$jail/dev/urandom"
 mount --bind "$compiler" "$jail/compiler";mount -o remount,bind,ro,nosuid,nodev "$jail/compiler"
 mount -t proc -o nosuid,nodev,noexec proc "$jail/proc"
 ulimit -t 45;ulimit -f 524288
 run(){ env -i HOME=/tmp PATH=/bin BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CACHE_DIR=/cache BLOOD_STD_STORE=/compiler/std-store /usr/sbin/chroot "$jail" /setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all "$@"; }
 run /bin/sh -ec '"'"'test ! -e /home && test ! -e /workspace && test ! -e /etc; caps=0; nnp=0; while read key val rest;do case "$key" in CapEff:|CapPrm:|CapBnd:) test "$val" = 0000000000000000; caps=$((caps+1));; NoNewPrivs:) test "$val" = 1; nnp=1;; esac;done < /proc/self/status; test "$caps" = 3;test "$nnp" = 1;count=0;while read name rest;do case "$name" in lo:) count=$((count+1));; *:) exit 12;; esac;done < /proc/net/dev;test "$count" = 1;echo ISOLATION_PASS_NETWORK_LO_ONLY_CAPS_ZERO_NO_PRIVATE_MOUNTS'"'"'
 run /compiler/blood --version
 run /compiler/blood new /work/pilot --lib
 cat > "$jail/work/pilot/lib.blood" <<"BLOOD"
namespace pilot
pub fn clamp_limit(value: u64, limit: u64) -> u64 {
    if value > limit { limit } else { value }
}
pub fn remaining(total: u64, used: u64) -> u64 {
    if used > total { 0u64 } else { total - used }
}
test "clamp fixed cases" {
    assert clamp_limit(0, 0) == 0
    assert clamp_limit(1, 0) == 0
    assert clamp_limit(5, 10) == 5
    assert clamp_limit(10, 10) == 10
    assert clamp_limit(15, 10) == 10
    assert clamp_limit(std.u64.MAX, 12) == 12
}
test "remaining fixed cases" {
    assert remaining(0, 0) == 0
    assert remaining(0, 1) == 0
    assert remaining(10, 5) == 5
    assert remaining(10, 10) == 0
    assert remaining(10, 11) == 0
    assert remaining(std.u64.MAX, 1) == std.u64.MAX - 1
}
BLOOD
 call(){ run /bin/sh -c '"'"'cd /work/pilot && exec /compiler/blood "$@"'"'"' shell "$@"; }
 TIMEFORMAT="wall_s=%R"
 echo CHECK_COLD; time call --frozen --json check
 echo CHECK_WARM; time call --frozen --json check
 echo TEST_COLD; time call --frozen --json test --engine vm
 echo TEST_WARM; time call --frozen --json test --engine vm
 echo TARGET_LIST; call --frozen test --list pilot.clamp_limit
 cat >> "$jail/work/pilot/lib.blood" <<"BLOOD"
pub fn forbidden() fails { std.sys.IoError } {
    std.sys.Stdio.write_out("should never run")?
}
BLOOD
 echo EFFECT_NEGATIVE;set +e;time call --frozen --json check; result=$?;set -e;echo "negative_exit=$result";test "$result" != 0
'
