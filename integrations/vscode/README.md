# T3 Code for VS Code (0.1.5 review candidate)

The original local Ace6Rings bridge contributions are MIT-licensed; see [LICENSE](./LICENSE) and [provenance](./PROVENANCE.md). The existing upstream T3 MIT notice remains in the repository root. Isolated Windows VS Code GUI qualification verified the status bar and actual secondary sidebar, no-workspace refresh guidance and disabled send; the optional real provider/manual caller remains a separate qualification.

## Start here (Windows)

The native view container ID is corrected to meet VS Code contribution schema rules after the 0.1.4 isolated GUI audit.

1. Install the matching **T3 Code QwenPool** Windows desktop build and open it from the Start menu. Complete its normal setup and make sure the project is registered.
2. Install the reviewed VSIX with VS Code's **Extensions: Install from VSIX...** command and open a trusted local project folder.
3. Click **T3 Code** in the bottom-right status bar, or run **T3 Code: Chat in Current Project** from the Command Palette (Ctrl+Shift+P). The T3 panel opens in the secondary sidebar. Choose your workspace if needed, select or start a conversation, and submit a prompt with the normal T3 confirmation. Existing approvals stay in T3. Built-in VS Code Chat remains available.

If offline, start the QwenPool desktop app, then click **Refresh** directly in the sidebar. If desktop startup reports a protocol error, fix/reinstall the matching T3 release first; do not copy any private profile into a different app or automatically retry an uncertain submission.

This Windows bridge targets the per-user installed QwenPool edition (%LOCALAPPDATA%\Programs\t3code-qwenpool\T3 Code QwenPool.exe) and its separate %APPDATA%\T3 Code QwenPool\server home. Legacy T3/portable applications are not selected automatically. There is no automatic launch, local-model start, or fallback; current desktop and CLI compatibility must be qualified before release. Linux T3 builds are separate from this Windows-only bridge.

### Build/test the extension

From this directory use the Node version specified by the T3 repository. Run npm test (uses Node's built-in test runner, no dependencies). A local VSIX may be made with a reviewed official @vscode/vsce installation using npm run package:vsix; installation is opt-in and no publisher authentication is needed for local VSIX use. Do not publish an unsigned local candidate as an official Marketplace build.

## Optional legacy scoped pilot (not the general QwenPool API)

**Most users should stop after the three setup steps above.** The old scoped pilot commands are preserved in the Command Palette under **QwenPool Scoped Pilot:** for explicitly qualified owner-local testing only. They are absent from the primary T3 sidebar toolbar. Do not use them with the normal QwenPool applet or its general API keys; those are a different contract. No normal T3 chat action invokes them.

This is an optional isolated source package. **Candidate only: not installed, not configured, and not a live qualification.** The parent reported that the R4 single scoped local canary completed HTTP 200, 90 input tokens / 166 output tokens, finish stop, independent code checks 2/2, then revoked the key and retired the model. The stable daily owner UI is a separate rollout. Qualify that exact service and owner grants before using this package. No live request or real credential use occurred here.

## Two distinct ways to use the local QwenPool caller

### A. Ordinary T3 parent chat (casual prompts)

Use the existing T3 Code secondary sidebar or T3 desktop app, pick the parent, enable Swarm / orchestrator, and ask normally. The installed local orchestration skill decides whether to delegate small scoped leaves. For the optional helper, the parent needs a separately installed, reviewed skill overlay (not distributed in this extension), the qualified fixed local coordinator, and a separately owner-provisioned process credential for the exact helper invocation. **The VS Code manual caller's stored credential is not transferred to T3.** If the helper, grant or qualified route is unavailable, swarm mode must stop rather than fall back to direct Swift or another provider.

### B. Optional explicit one-shot leaf in VS Code (manual)

This is independent of T3 chat and does not run any parent or auto-router. It is an explicit controlled leaf operation, useful to test a scoped packet:
1. After the daily coordinator source/owner UI are qualified, the owner starts the stable loopback service at `http://127.0.0.1:18769/v1` and creates the properly scoped, revocable caller key with their owner controls (one active grant, explicit per-job approval).
2. In trusted local Windows VS Code, run **QwenPool Scoped Pilot: Configure Local Caller** from the command palette. Confirm you verified this exact owner service and current assigned caps. Daily maximums are 4096 conservative input units, 192 output tokens, 65536 native context tokens; use lower assigned values as appropriate. 512 is not qualified for daily use. Manually enter the existing scoped caller key in the password field, not the native engine key, not a prompt. The extension stores the binding only in VS Code encrypted SecretStorage, never a plaintext settings/state file, and never sends anything during setup.
3. Open a new untitled editor or an explicit local document containing a compact JSON leaf packet (sample below). Select **only the intended packet**, not the whole repository or other files. Run **QwenPool Scoped Pilot: Estimate Selected Leaf Packet**; this uses no key or network. Set inputEstimate to at least the reported measurement without exceeding the grant. Adjust output/context caps to fit.
4. Select the exact packet again, run **QwenPool Scoped Pilot: Submit Selected Scoped Leaf**, and review the explicit native confirmation. The extension freezes the selected packet, checks scope/limits, sends exactly one local non-streaming request with the encrypted-storage key only in Authorization, and waits for the owner's normal job review/approval. The response appears as an untitled JSON editor result, not a saved file or automatic edit.
5. Treat output as a candidate: check scope and independent acceptance. Length is incomplete. A successful daily response must contain the exact requested model alias, one nonblank assistant text, no function/tool call fields, and positive, internally consistent actual usage within caller caps. Missing or contradictory fields fail closed. Private native receipt remains coordinator-only.
6. If a request has ambiguous admission, check the owner's job records. **QwenPool Scoped Pilot: Acknowledge Checked Owner Records** clears only the local persisted Boolean-only unresolved-admission marker, not actual server state, and never resubmits. The guard is set before an explicit POST; if it cannot be stored no request is sent. Every HTTP error (including 401, authorization may change at egress after execution) preserves the guard until manual owner-ledger reconciliation. A successful reply only clears the guard after it is shown in the result editor; a display failure leaves it set. It survives extension restart without storing any key, task, output or identity. Check owner records and explicitly acknowledge before another submission. This is not a cross-process lock; the coordinator remains authoritative for one active grant. **QwenPool Scoped Pilot: Forget Local Caller Credential** deletes the local encrypted binding only; revoke the actual key separately in the owner controls.

Daily timeout is bounded at 740 seconds, covering owner review (120 s), run (600 s), and 20 s margin including queue; a timeout remains ambiguous and must not be retried automatically. No background model calls, implicit editor context, whole-file upload, source expansion, tool calling, direct inference endpoint, proxy, alternate port, remote route, redirects, automatic key creation, auto secret transfer, automatic retry, or provider settings changes. Existing T3 sidebar, open/refresh/thread operations, and skill toggle are unchanged. The manual caller reads the selected range only. It never accesses a secret during activation, estimate or canceled setup, and cannot automatically dispatch on a T3 parent prompt.

## Standalone optional helper / T3 overlay

`qwenpool-leaf.cjs` is the same one-shot text helper used by the optional manual UI. The exact daily endpoint is hardcoded (owner config must match) and the alias is `qwenpool/swift-iq3`; non-streaming. The owner must explicitly configure the separately approved local helper process's fixed config path and inject the scoped credential through a trusted private process-secret mechanism. Do not embed credentials in argv, prompts, code, settings, or files. No automatic reading of existing T3 provider credentials. If a secure operator-provisioned injection method is unavailable, block. Use the separately qualified local-text-caller skill documentation; it is not bundled here.

The helper's config lives at `~/.qwenpool/t3-caller/config.json` only; example intentionally uses invalid port 0. It checks POSIX private ownership/mode; Windows ACL qualification remains an explicit operator responsibility. The encrypted VS Code credential doesn't prove listener identity: owner must verify their expected loopback service; same-account malicious processes are not isolated by this design. No public deployment or cross-host exposure enabled.

## Build an optional local VSIX

From this integration directory, first run the four source test files with Node 26.15.1: `node --test test/bridge.test.js test/qwenpool-daily-ui.test.js test/qwenpool-leaf.test.cjs test/view.test.js`. No provider or model is needed. To package for local Windows x64 use a verified Microsoft-published `@vscode/vsce` 4.1.1 toolchain. The previously reviewed package used the verified toolchain with `node <isolated-vsce-tooling>/node_modules/@vscode/vsce/vsce package --target win32-x64 --no-dependencies --no-rewrite-relative-links --no-gitHubIssueLinking --no-gitLabIssueLinking --out <private-output.vsix>` (the old pre-license package additionally used `--skip-license`; do not use that flag on this MIT-licensed source); keep the output outside this source checkout. This command does not install the extension. Do not use an unpinned downloader. The new license metadata is source-only; a fresh package would require its own digest and distribution check.

## Tests

The v0.1.3 baseline passed 59 checks. This v0.1.5 candidate passes 63 checks with Node v26.15.1, including the new installed identity, status bar, and offline cases. No real keys or live socket requests. This is an isolated source candidate. Build a local VSIX only after the matching desktop is qualified; prior installed versions remain untouched.

VS Code official SecretStorage API: https://code.visualstudio.com/api/extension-capabilities/common-capabilities



