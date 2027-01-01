# QwenPool Workbench: T3-inspired responsive prototype

**Offline synthetic preview; not an installed or live service.** Open index.html locally in a browser. No server, API key, model call, host enrollment, or network access is needed.

This is a desktop and mobile-friendly workspace with chat, host/pool inspector, jobs, layered plan overview, settings, theme switching, and explicit bounded task review. Auto chooses only the currently qualified kind of local text leaf in the fixture. Unqualified models are displayed disabled. Host counts are zero, not health checks. Simulated jobs are marked mock; candidate outputs are only synthetic, and independent acceptance is still required.

## Open-source attribution

Adapted from the layout and theme principles in T3 Code, commit a067a868acb8e737b3e7296a2a4c5151cc995ea0 (T3Code-Qwen / upstream T3 Code). Relevant source was apps/web/src/index.css and the AppSidebarLayout, ChatCanvas, ChatComposer, ChatHeader, RightPanelTabs and Sidebar components. Used T3's MIT-licensed design tokens for radius, sidebar insets, topbar height, chat width, inspector width and blue primary accents; adopted its sidebar/chat/detail organization. Independently implemented static HTML, CSS, SVG and JavaScript; no copied proprietary application. Full T3 MIT notice included in LICENSE-T3-MIT.txt. QwenPool contribution marked AGPL-3.0-only in the source headers.

## Integration boundary for the portable T3 frontend

- workbench.fragment.html is static root markup with the data-qp-workspace attribute. Render it as a trusted bundled template, never substitute model output in the markup.
- style.css scopes its selectors to .qp-workspace; the standalone page body rule applies only to .qp-preview-body.
- logic.js exposes pure fixture logic and a synthetic adapter.
- app.js exposes mountQwenPoolPreview(root, logic), returning a cleanup/dispose function. A React route may hold the root using a ref and invoke mount in an effect; dispose during unmount. It also auto-mounts the standalone index on browser load. Use the module exports in a supported bundler.
- The fixture does not replace actual T3 sessions or their provider UI. The future real adapter must be a separately reviewed implementation, with actual job eligibility and owner approval, authenticated responses, current capabilities, cancellation/revocation, and independent acceptance. Do not silently convert synthetic availability into real availability.

Build: node build-preview.cjs. Pure tests: node --test test/logic.test.cjs. Browser tests: python test/browser_smoke.py (existing Python Playwright / Microsoft Edge installation). The standalone HTML embeds hash-bound CSS/scripts and has CSP connect-src none. All untrusted prompt/candidate display uses textContent, not HTML execution.

## Daily loopback contract and real phone requirements

The previously qualified single-canary local contract is fixed to the **local computer** coordinator, text-only, Swift IQ3, 4096 conservative UTF-8 input units, 192 output tokens, context bound 65536, one explicit task and owner review. There is no live call in these fixtures. A phone's loopback is its own phone, not a PC. Real mobile access requires a separately qualified owner-authorized authenticated private HTTPS gateway, restricted Tailscale reachability (no public Internet and no Funnel), a session credential held in memory rather than URL or localStorage, and explicit host/peer admission and revocation. Never access the model engine directly. This prototype changes no ports, Tailscale policy, host or caller settings, credentials or installed T3. Real iOS Safari, actual private transport, resource behavior and security have not been qualified.

## Verification

8/8 pure tests passed; Edge headless browser walkthrough passed at 1280x850 and emulated touch/mobile 390x844, including task review cap blocking, mock job transitions, two/three-layer preview, settings/navigation and theme selection. No page errors, overflow, or external HTTP(S) requests during walkthrough. 12 screenshots record light/dark home, review, status and layered previews. Browser walkthrough is not an actual iPhone device test.
