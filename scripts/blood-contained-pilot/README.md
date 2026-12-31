# Optional Blood v0.0.28 contained pilot

Advisory parent-operated Linux experiment, not T3 runtime integration or installation. The publisher's immutable [v0.0.28 release](https://github.com/anomalyco/blood/releases/tag/v0.0.28) is signed commit `c3b7430d145ebedb7248e0b92a86780d14c8c211`. Linux x86_64 `blood-0.0.28-linux-x86_64.tar.gz` is 149681457 bytes, SHA-256 `6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b`. No binary bundled. Windows x86_64 is experimental; no Windows or native build test claimed. The [security policy](https://github.com/anomalyco/blood/blob/v0.0.28/.github/SECURITY.md) documents ownership checker gaps, runtime contracts not proofs, conditional capabilities and unaudited crypto/TLS. Language effects are not OS isolation.

## Reproduce under explicit parent approval

Use a disposable isolated Linux x86_64 environment, not the user's PC/workspace. Obtain only the exact official release archive; verify published SHA independently. Review both scripts. Prepare a new empty mode-0700 parent-owned scratch directory and use `bash run-fixture.sh /path/to/verified/archive /path/to/new-empty-private-root`. Preparer checks size/digest, rejects links/traversal/duplicates/special/privileged files, extracts exact reviewed archive. Exclusive trusted filesystem/process custody required (not defense against malicious same-user process). Runner requires `unshare` user/mount/PID/network namespace, tmpfs/chroot, trusted system libraries, setpriv, timeout and bounded read-only system assets. Refuses failures; proves separate network namespace with only lo, no `/home`, `/workspace`, `/etc`, zero permitted/effective/bounding capabilities and NoNewPrivs=1 before running pinned compiler, minimal environment, offline settings, no package/FFI, bounded runtime. Do not retry with weaker isolation. No network, global PATH, installers, host or T3 changes. Verified extraction remains in scratch; synthetic project/cache in tmpfs disappear on exit.

Use bundled `share/skill/SKILL.md` SHA `d14c3800aba5bd507a0b70b2f924eff56626969e5beb78f9a5861d39880632f6`, `std.sig` SHA `10d0b26afd4aa9f637a1b5d5edb4d1f662190482b138e5f800d294aa3c486a37`, and [pinned workflow](https://github.com/anomalyco/blood/blob/v0.0.28/docs/compiler-workflow.md); only relevant sections. `new` cannot use `--frozen`, but isolated synthetic creation has no network. Check/test use `--frozen` locked/offline. The runner collects evidence only: shell exit 0 is not acceptance (the deliberate negative checks only nonzero). Parent independently parses the exact test IDs/count/status and expected `service_wiring` diagnostic at the exact source location before acceptance. Test list is not acceptance. No actual user project or arbitrary generated code is run by this fixture.

## Actual isolated observations

113 regular entries, 284716676 payload bytes, 272 MiB extracted. Compiler binary SHA `988ce52183d0709b86602a9cc49d8a83282b25a636c196c384806868568cba10`. `--version`: `blood 0.0.28 (#de7e0ab5, store vintage #b6a0044a)`; embedded build ID differs from signed release commit. Two pure functions, two tests totaling 12 fixed assertions; both ran and passed, no skip/refuse/omission. First workspace check uses bundled precompiled std (not full OS/compiler cold boot). Original observed timings:

| Gate | First run | Warm repeat | Evidence |
|---|---:|---:|---|
| `--frozen --json check` | 0.191s | 0.017s | rechecked 4 then 0, second seal hit |
| `--frozen --json test --engine vm` | 1.271s | 0.496s | 2 executed/2 passed both, cached 0 |
| `test --list pilot.clamp_limit` | one reaching test | — | depth 1, executed 0 |
| Invalid missing `needs { std.sys.Stdio }` | 0.324s | — | exit 1; service_wiring at lib.blood:25:5; rechecked1, prior accepted head preserved |

Single observed runs in disposable cloud VM; no inference speed, broad compiler performance, memory safety or sandbox guarantee. Native build unqualified (Clang unavailable). A Qwen experiment is separate: freeze test IDs and fixtures independently, compare ordinary vs targeted version-matched context and compiler feedback, record accepted work, wall time, all generation and premium parent repair tokens; same final acceptance suite. No production auth/transport or private data.
