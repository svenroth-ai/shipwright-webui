# Commit Change Log

Generated: 2026-12-03T01:46:13.297858+00:00
Source-State: run=iterate-2026-12-03-12-watcher-items base=9562460c724c
Consistency-audit: last run 2026-09-29 (65 days earlier) — PASS
Total commits: 1087

## Commit Distribution

```mermaid
pie title Commit Types
    "fix" : 414
    "feat" : 304
    "chore" : 172
    "docs" : 90
    "test" : 37
    "refactor" : 37
    "other" : 18
    "ci" : 8
    "perf" : 5
    "build" : 2
```

## Changes by Type

### Fixes (fix) — 414 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-12-02 | mission-context | read FR-table cells by header name (Capability column) (#664) | f624926e311f |
| 2026-12-02 | security | bump react-router, vite and katex to patched versions (#663) | c4c489d588e8 |
| 2026-12-02 | security | bump ws to 8.23.1 (CVE-2026-140009) (#662) | 443c85822d31 |
| 2026-11-30 | tasks | resolve a missing task cwd from the project, never the server dir (#645) | 92e140768295 |
| 2026-11-28 | security | bump hono, @hono/node-server 2.x and @hono/node-ws (#638) | 9a7f77ed1d67 |
| 2026-11-25 | terminal | write chunked pty input off the event loop (#632) (#633) | e58eb7025cb6 |
| 2026-11-24 | org | close the six proposal-window limits left by #629 (#630) | ee904d3afefd |
| 2026-11-23 | org | list and countersign proposals written with the leadwright daemon header (W1) (#624) | 5717e7b588d5 |
| 2026-11-23 | inbox | reminders follow-ups - badge "!" for unreadable reminders, deep link from Open in Triage, no warning for projects without a triage log (#622) | e32fcf844958 |
| 2026-11-18 | viewer | in-page #fragment links in HTML preview scroll instead of opening a new tab (#613) | fd003cb656a1 |
| 2026-11-18 | viewer | render relative images embedded in Markdown files (#612) | 62a28031f821 |
| 2026-11-17 | smartviewer | keep tables intact through the markdown editor, add table source editing (#609) | f65594656a87 |
| 2026-11-16 | mission | identify finished runs merged on origin/main but not pulled locally (#608) | 03171889ee85 |
| 2026-11-13 | events | read the event folders from .shipwright/events/ (#605) | 52592d67defd |
| 2026-11-13 | triage | solid lanes, wider spacing, hover action strip on the right (#601) | 53404c3fd2cc |
| 2026-11-12 | smartviewer | markdown editor keeps tables, task lists, images and fences intact; renders mermaid (#596) | d70179b02bc5 |
| 2026-11-11 | smartviewer | readable large Mermaid diagrams (#592) | 054d05965f8b |
| 2026-11-10 | smartviewer | follow relative links between files in-pane, across folders (#591) | 57564ba05595 |
| 2026-11-08 | codex-watcher | stop self-check reminder re-arming from its own echo (#583) (#584) | 6a60d504873e |
| 2026-11-04 | ui | list load-error state readable on the photo backdrop (#572) | 1ebffeb1554b |
| 2026-11-04 | wizard | readable empty state + calmer readiness banner (#571) | 6d0f80444fe1 |
| 2026-11-03 | terminal | first tap on a file path opens it on a phone; spec 106 asserts post-#565 behaviour (#569) | 69008390af6d |
| 2026-11-03 | terminal | a file path wrapped over several rows is one link (#568) | fd818c955f60 |
| 2026-11-02 | mission | Info sidebar never overflows sideways; long Outputs names ellipsize; gone Outputs files are hidden (#567) | 520a8bf04faa |
| 2026-11-02 | viewer | HTML preview shows relative images, fonts and imported CSS, also for pages outside the project (#566) | fe8824a7ecb3 |
| 2026-11-02 | mission | every Mission document opens in the Info Viewer; dead paths are not links (#565) | 4b3015afe57a |
| 2026-11-02 | mission | viewer tab width + Mission viewer tabs, running-agent staleness, compaction row, hand-back cap (#564) | 852b242f622b |
| 2026-10-31 | viewer | inline only .css stylesheets of an HTML file; add E2E + full review record (#552) | a6f94246f962 |
| 2026-10-31 | viewer | apply linked stylesheets and add pop-out for HTML files (#551) | 7b7be0400812 |
| 2026-10-29 | preview | open the host named by the profile's dev_server.host (#541) | b5a031079a5b |
| 2026-10-28 | campaigns | explain both ways to start a campaign on the board (#538) | 3659c9a2960e |
| 2026-10-28 | security | renew the @hono/node-server accepted risk until 2027-01-28 (#539) | d0b84520f554 |
| 2026-10-17 | deps | migrate the markdown editor to tiptap 3 and tiptap-markdown 0.9 (#530) | 697c943a8f81 |
| 2026-10-17 | deps | bump vitest to 4.1.12 (clears @vitest/mocker advisory) (#529) | 5bf0ec7f773a |
| 2026-10-17 | deps | clear all high and critical npm audit findings (#528) | 850b40a22c02 |
| 2026-10-10 | ui | remove the big gaps between Triage cards on iPad/iPhone Safari (#524) | 17ba67d62908 |
| 2026-10-10 | ui | equal-height Task Board toolbar controls (#523) | c84809abcfe0 |
| 2026-10-10 | terminal | paste browser-clipboard images with Ctrl+V and Alt+V (#521) | 078a97a4c8c8 |
| 2026-10-08 | ci | ignore the sibling shipwright action by its full Dependabot name (#512) | 8cdf49c4cb0e |
| 2026-10-08 | ui | tablet board lanes, on-demand Smart Viewer, soft-keyboard fit and phone polish (#504) | d678cc92e469 |
| 2026-10-02 | deploy | bind loopback when the tailscale HTTPS front is on (#501) | 377256ed8dfa |
| 2026-09-30 | test | probe PowerShell once and fail loud in CI for the smoke suites (#499) | ca154defe4a1 |
| 2026-09-29 | webui | pin Claude tier aliases to the Codextender launch alias (#493) | b567a15e1f89 |
| 2026-09-28 | webui | Mission activity feed completeness (session-start anchor, mid-file Run-ID recovery, transient-error/note styling) (#492) | f179c230af5a |
| 2026-09-28 | webui | unset CLAUDE_CODE_MAX_CONTEXT_TOKENS on probe-miss + suppress auto-mode notice (#490) | b4c2b853f92b |
| 2026-09-28 | e2e | delete fixture task in 35-no-chat-panel.spec.ts cleanup (#488) | a3d4ef99ac13 |
| 2026-09-26 | webui | set CLAUDE_CODE_MAX_CONTEXT_TOKENS for Codextender launches (#486) | 1b95183b2e72 |
| 2026-09-26 | webui | remove Codex Implementation-model override field (#485) | 20af8d18ef4b |
| 2026-09-26 | webui | gate runtime badge on availability, and Claim filter on Leadwright presence (#482) | 35e4e620a8cc |
| 2026-09-24 | webui | disable unwired Codextender review-model fields (#481) | a98e218a2be4 |
| 2026-09-20 | webui | generalize Codex-runtime liveness flip to every actionId (#478) | 5213ab3b6363 |
| 2026-09-20 | webui | Mission activity feed transcript fidelity (#479) | d17fc9977ac3 |
| 2026-09-20 | webui | Codex-runtime launch missing phase + unprefixed SKILL.md path (#476) | 7f60f952e253 |
| 2026-09-19 | webui | Codex-runtime terminal flicker during a turn (-c tui.animations=false) (#475) | c4048ecfd91e |
| 2026-09-19 | webui | Codex launch fails on Windows PowerShell 7 (PSReadLine multi-line buffer corruption) (#474) | 371f9a36ddbe |
| 2026-09-19 | webui | Codex model-tier panel — real Plan review / Review overrides, drop reviewer-identity display (#473) | d6da40b028cf |
| 2026-09-19 | webui | restore visible phase description text in New-Project wizard plan card (#472) | 11603cf29cf9 |
| 2026-09-17 | webui | hide model-tier override dropdowns for Codex-driven tasks (#470) | e4654b24c8f4 |
| 2026-09-17 | webui | Mission activity feed render fidelity (#469) | 847bdf3651fc |
| 2026-09-16 | server | resolve Codex CLI's Windows .cmd PATH shim in the probe (#468) | eb93734c708d |
| 2026-09-16 | main | regenerate settings.png visual baseline for Codex Light UI (#467) | d027462bf036 |
| 2026-09-12 | webui | mobile Triage/task-form layout — height chain, spacing, filter collapse (#465) | f7866383bfd0 |
| 2026-09-11 | triage | local status precedence outranks a foreign status in the composer (#464) | 4b84fa5cb2de |
| 2026-09-11 | webui | distinct list load-error state + run-mode default sentinel (#463) | fda1aeabde75 |
| 2026-09-11 | spec | move FR-01.31/33/35 provenance notes after their bullets (#462) | 15f183ccfa8d |
| 2026-09-11 | compliance | reconcile B7/G2/I5 detective-audit findings (#461) | 035658c49a18 |
| 2026-09-09 | deploy | scope tsx-watch kill sweep to the deploying repo (#459) | c6776f774ebc |
| 2026-09-09 | ci | remove the traceability-manifest gate and its regen-PR job (#455) | 3f4439a27445 |
| 2026-09-09 | a11y | phone touch-target audit + icon-only new-task trigger (#454) | 81cb38b5a7c7 |
| 2026-09-09 | main | restore TaskBoardPage.tsx bloat-baseline entry to 446 (#456) | 1a0cbc585ea9 |
| 2026-09-09 | compliance | reconcile B7/G2/H1/H2 detective-audit findings (#450) | 1e7378f49a72 |
| 2026-09-08 | ci | traceability manifest gate becomes advisory + auto-opens regen PR (#449) | c496e87e759d |
| 2026-09-08 | main | regenerate stale traceability manifest (terminal escape hatch) (#448) | 0f6d761c04dd |
| 2026-09-08 | main | regenerate stale traceability manifest (schema v4 pin bump) (#446) | 5d7beb66d64f |
| 2026-09-07 | main | regenerate stale traceability manifest (FR-01.73 lead-setup wizard) (#444) | bbf22883de7c |
| 2026-09-07 | main | regenerate stale traceability manifest (w5 layer-promotion) (#443) | 78384efe1147 |
| 2026-09-07 | main | regenerate stale traceability manifest (v4 fixture tests) (#441) | 61f5fdc3e0d4 |
| 2026-09-07 | main | regenerate stale traceability manifest (w4 tag-backfill bindings) (#438) | 5148beeafaa9 |
| 2026-09-07 | main | regenerate stale traceability manifest (FR-01.02/10/35/71 bindings) (#436) | 15820d108c7b |
| 2026-09-06 | smartviewer | top-align table cells in the file preview pane (#433) | dd1fd8c4e60c |
| 2026-09-06 | smartviewer | auto-fit table column widths + accessibility fixes (#430) | 4ade5aba1915 |
| 2026-09-06 | tablet | terminal reconnect visibility, title truncation, Ship's Log independent scroll (#429) | d3b3652de70d |
| 2026-09-06 | server | state FR-04.28 lock contract explicitly at shared lock sites (#428) | 91160decbd6f |
| 2026-09-06 | launch | arm a permission perimeter on claim-authorized launches (#425) | 08ad4b2e0f4d |
| 2026-09-05 | terminal | chunk pty.write() to stop a large-launch-command hang on macOS (#420) | b2d8082448cc |
| 2026-09-05 | pr-review | swap PR-review gate default model from GLM 5.3 to GPT-5.6 Luna (#421) | 8d459bf90026 |
| 2026-09-05 | mission | stop inventing feed sentences, never crop, surface full command/review/answer content (#422) | 9991087daf35 |
| 2026-09-03 | pr-review | log every decision to CI stderr, not just unknown ones (#416) | 76de77895cf5 |
| 2026-09-03 | launch | let the claim holder launch a claimed task (FR-04.22/V5) (#418) | 13949de8edb0 |
| 2026-09-03 | bootstrapper | resolve the network-profile bind host when probing the port (#415) (#417) | 2e6f3c37bddb |
| 2026-08-31 | markdown-editor | preserve raw HTML blocks byte-for-byte on save (#402) | 6bd95e6a67f4 |
| 2026-08-31 | mission | mission tab feed staleness, timestamps, banner recognition, scroll direction (#401) | 1e66182d43fb |
| 2026-08-31 | compliance | reconcile B7/H1/H2/H6 audit findings (#400) | 539b5f79ace1 |
| 2026-08-31 | triage | widen file-viewer panel to cut vertical scrolling (#399) | aae7745a9ae4 |
| 2026-08-30 | triage | file viewer scroll (v/h), dead links to nonexistent files (#397) | cf00a9c26e24 |
| 2026-08-27 | terminal | tear down replay interaction modes; reconnect WS on Reopen/Retry (#393) | 81dcaac0ab13 |
| 2026-08-27 | mission | carry split-turn narration to its own card, bounded across test/question turns (#392) | eadcf0087fad |
| 2026-08-26 | grade,triage | spawn grade.py and triage_cli.py via uv run, never a bare system python (#390) | 9e35cd62d3a1 |
| 2026-08-26 | wizard | make the Grade door's band pill legible on the photo backdrop (#389) | 0e8e46e9af81 |
| 2026-08-26 | mission | scope blocker recovery to the current card's own composition (#388) | 50cf97286f56 |
| 2026-08-24 | terminal | a read-only reader can scroll and copy inside a live session (#386) | ad4e4e964a82 |
| 2026-08-24 | bootstrapper | swap on a republished @next instead of attaching to the stale server (FR-01.49) (#385) | 28de58f5c287 |
| 2026-08-24 | wizard | new-door deep-link lands on step 1; legible WzOutline Back button (FR-01.51) (#384) | 337ecf90ee75 |
| 2026-08-23 | readiness | probe augments its lookup PATH so a uv in ~/.local/bin is found (FR-01.51) (#383) | 6c97c4df44eb |
| 2026-08-22 | mission | activity-feed classification, fallback text, and wrong-identity Delivered card (#382) | 698883191f16 |
| 2026-08-22 | readiness | accept uv-managed Python, name per-tool installs, legible not-ready banner (FR-01.51) (#381) | c387db52a4c1 |
| 2026-08-22 | bootstrapper | detect ~/.local/bin prereqs + accept uv-managed Python + OS-aware hints (#380) | 1df99bf1dc6c |
| 2026-08-22 | bootstrapper | npx cold-start — ship cron-parser (+dep-drift guard), write boot log, hard-stop on missing prereqs (#379) | 80e2bbf19533 |
| 2026-08-22 | bootstrapper | run under npx .bin symlink — realpath the main-module guard (#378) | bc1663b71386 |
| 2026-08-17 | deps | complete hono CVE fix -- patch bootstrapper/, raise both declared floors (#375) | 34de15ec729f |
| 2026-08-17 | server | patch hono to 4.13.2 (CVE-2026-69207/-71848/-71849/-71850) (#374) | 482af39ba9d7 |
| 2026-08-17 | task-lifecycle | Edit Task form parity, Launch-from-Backlog, Reopen re-arm (#372) | dda5bdff820f |
| 2026-08-16 | e2e | resolve touch-safe test hang, split 90-phone-responsive for bloat headroom (#370) | 03bc176bc7e8 |
| 2026-08-16 | e2e | assert locked ProjectContextStrip, not select, on phone new-task drill-in (#369) | 81398de88880 |
| 2026-08-15 | gitignore | stop silently discarding decision-drop ADRs (#368) | 690ac4895077 |
| 2026-08-14 | terminal | cap launch-preview banner height so long commands don't zero out the xterm canvas (#367) | 358266ac3adf |
| 2026-08-13 | external | lower and unify the task-description length cap (#364) | 332f2e2a46e6 |
| 2026-08-11 | e2e | isolate mutable Playwright harness (#361) | c42a562e08bf |
| 2026-08-10 | triage | route Command Center writes through CLI (#357) | 03e4d5d7256d |
| 2026-08-09 | triage | match Board control chrome for filter chips; fix Preview button contrast + scope (#356) | 072372bb3bae |
| 2026-08-09 | triage | resolve amend events in the reader; add Edit-in-place UI (#355) | c867fbee0763 |
| 2026-08-08 | mission | epoch-gate tests.total to the toolchain's collected-count convention (#351) | a1772974d8fa |
| 2026-08-05 | ci | bump github/codeql-action from v3 to v4 (#349) | 76943483acb6 |
| 2026-08-05 | ci | bring the vendored Tier-3 PR reviewer to canonical parity (security) (#329) | c57adb5dd601 |
| 2026-08-01 | ci | a passing Tier-3 review retracts its own superseded verdicts (ports ADR-117) (#343) | 9d4e8a53d382 |
| 2026-08-01 | security | re-vendor the accepted-risk gate and retire the backstops it makes redundant (#341) | 01b25b17eb39 |
| 2026-07-31 | ci | split the Tier-3 PR review so a fork PR is reviewed instead of passing (#338) | 6e13aaf41d89 |
| 2026-07-31 | mission | read review passes and record versions we do not know, and say when we did (#339) | ce21323ea023 |
| 2026-07-31 | security | resolve Windows .cmd shims without a platform shell (FR-01.05, FR-01.49) (#340) | bcbe20e850c0 |
| 2026-07-30 | terminal | resync after dropped WS bytes instead of repainting over the hole (FR-01.28) (#335) | 18de25b65b30 |
| 2026-07-28 | ci | pass --ignorefile so .trivyignore.yaml is actually read (#330) | 1d04a035bfe3 |
| 2026-07-28 | security | patch two reachable CVEs, register three unreachable ones (#328) | e901d8c42d3e |
| 2026-07-27 | terminal | revive the dead socket on user interaction, and detect it faster (FR-01.28) (#327) | 91e7d5d1ff83 |
| 2026-07-27 | terminal | repaint the pty after a snapshot replay instead of patching over it (FR-01.28) (#326) | 74d99e383949 |
| 2026-07-24 | terminal | render via the DOM renderer by default; GPU acceleration becomes opt-in (FR-01.28) (#325) | e6d8e8eb78f8 |
| 2026-07-24 | terminal | revive the socket on OS wake via clock drift, not browser events (FR-01.28) (#324) | fb6122283507 |
| 2026-07-23 | mission | show a finished run's full record, not just Decisions (FR-01.66) (#323) | 48e6c4ef25eb |
| 2026-07-22 | compliance | reconcile the audit at its causes, and keep C1 able to fail (#317) | 884dfeae38ce |
| 2026-07-21 | ui | the title bar reaches the right edge on every route (FR-01.48) (#312) | 98c4181a62b5 |
| 2026-07-21 | terminal | keep reconnecting after an OS sleep instead of going inert (FR-01.28) (#310) | cc5679ee7eff |
| 2026-07-21 | mission | recover the run identity from the session's own commit footer (FR-01.66) (#309) | b3045652195f |
| 2026-07-21 | ui | put the All-Projects "New" button on the one primary-button standard (FR-01.38) (#307) | 0da9b5a1f419 |
| 2026-07-21 | mission | source the Spec artifact from the never-evicted event log (FR-01.66) (#305) | 10652b2eaf2f |
| 2026-07-21 | triage | close a first-write file-system race in the triage.jsonl header bootstrap (#303) | 795785c025e3 |
| 2026-07-20 | ui | stop the More-options divider colliding with the rounded corners, and lighten task-form field borders (#300) | d4163f68287f |
| 2026-07-19 | mission | read the decision-drops, and stop calling a degraded campaign read "ok" (FR-01.66) (#299) | 4f64a7cc8063 |
| 2026-07-19 | mission | derive "Where it stands" from the session's real phase (FR-01.66) (#297) | 421dcdbe6afb |
| 2026-07-19 | ui | grey-beige task forms, readable form contrast, and one real title-bar button standard (#293) | 94093a6ff330 |
| 2026-07-19 | events | recover concatenated records across all three event-log readers (#294) | a0d7be7a9dcc |
| 2026-07-18 | triage | recover concatenated records on the append-only triage log (FR-01.30) (#291) | 7a27143198a2 |
| 2026-07-17 | board | colored-glass column panels tinted per column (Sven feedback) (#279) | 429fff20dde8 |
| 2026-07-17 | design | readable on-photo headers · visible column panels · prototype filter funnel (#276) | 870f02310ffd |
| 2026-07-16 | appearance | stop the .on-photo text-shadow leaking onto solid-surface typography (FR-01.48) (#265) | e4e4beaddc6d |
| 2026-07-15 | terminal | handle pty spawn on a vanished cwd, not an uncaught 267 (FR-01.28) (#254) | c7c90e7ca13a |
| 2026-07-15 | e2e | align v0-9-5-task-type-matrix snapshot header to v2/6.0.0 (#253) | 1d57901f76b4 |
| 2026-07-14 | create-dialog | stop the modal body squeezing "More options" shut (flex clip) (#250) | 6279f75bb0a4 |
| 2026-07-14 | deploy | delegate kill+start to a detached swapper so the deploy can't kill itself (#249) | 4265a4333d55 |
| 2026-07-14 | terminal | heal the WebGL glyph atlas on a re-show, not just repaint it (FR-01.28) (#248) | e007c434f35a |
| 2026-07-12 | terminal | preserve richer snapshot on last-detach flush (ADR-096 shared gate) (#246) | 175f586cc103 |
| 2026-07-12 | preview | treat empty stack.frontend {} as backend-only in boot coherence check (D23/F32) (#245) | f5c0025dc545 |
| 2026-07-12 | tasks | validate title at create + fork like PATCH — reject newlines/over-length, no orphan fork (D22/F27) (#244) | 7246e6f6dca9 |
| 2026-07-11 | preview | host-pin the returned preview URL + reject an invalid dev_server.port (D21/F10,F30) (#243) | 50c2d40eaaab |
| 2026-07-11 | preview | manage dev-server child lifecycle — drain, dedup, tree-kill (D20/F11,F12,F13) (#242) | 89ddc976acf3 |
| 2026-07-11 | terminal | sweep orphaned snapshot tmp staging files (D19/F26) (#241) | 857fef834a3b |
| 2026-07-11 | launch | emit --resume when the JSONL already exists (D18/F14,F28) (#240) | cf5cffec5f64 |
| 2026-07-11 | errors | central 409 (ELOCKED) + 400 (bad JSON body) mapping in the global error handler (D17/F29,F33) (#239) | d9308296f45f |
| 2026-07-11 | scrollback | group a task's files before TTL-deleting so a fresh .log vetoes its expired .log.1 (D16/F25) (#238) | f64d830d9eac |
| 2026-07-11 | transcript | stop the poller on terminal state + one poller per page (D15/F21,F22) (#237) | ae23866ee0b0 |
| 2026-07-11 | scripts | PS1 prod start/stop honor $PORT like their .sh twins (D14/F35) (#236) | 71da1e82ee61 |
| 2026-07-11 | installer | write the autostart VBS as UTF-16LE so non-ASCII repo paths survive (D13/F18) (#235) | 78c1b150f584 |
| 2026-07-11 | terminal | strip webui PORT/VITE_PORT/HONO_HOST from the embedded-pty env (D12/F17) (#234) | 59918355c50e |
| 2026-07-11 | dev-restart | kill only the real listener PID — LISTENING + exact-port + IPv6 (D11/F16) (#233) | c3ebf52e1eee |
| 2026-07-11 | run-config | stat-probe retry + last-good TTL above poll cadence + client no-latch on transient invalid (D10/F15) (#232) | 68f89d4b7ff0 |
| 2026-07-11 | file-write | reject a .md-named symlink escape on PUT /file (D09/F09) (#231) | 545637955b53 |
| 2026-07-11 | projects | tolerate a corrupt projects.json on boot + atomic persist (D08/F07) (#230) | b4f7b8268130 |
| 2026-07-11 | launch | project-scope master-shadow reuse + stamp guard identity (D07/F06,F34) (#229) | c66dc7f51ea8 |
| 2026-07-11 | transcript | terminal states immutable on poll + dirty-checked persist + findByUuid retry (D06/F04,F23,F24) (#228) | 432a581c4a98 |
| 2026-07-11 | store | merge sdk-sessions under lock + atomic write, no cross-instance data loss (D04/F08) (#226) | e456023ef5a3 |
| 2026-07-11 | preview | win32 dev-server spawn via PATHEXT + cmd.exe wrapper (D03/F03,F31) (#225) | 2bd6ac2b05f1 |
| 2026-07-11 | terminal | WS re-attach replays disk snapshot after pty death (D02/F02) (#224) | 8f8f43b72825 |
| 2026-07-11 | delete-cascade | tear down live pty + fence snapshot clear on task/project delete (D01) (#223) | 6f49ae089961 |
| 2026-07-08 | create-dialog | make More-options panel readable (grey header, lighter body, white fields) (#214) | f19c3648dbc8 |
| 2026-07-08 | compliance | reconcile detective-audit B7/D3/G2/H1/H2 post-v0.21.0 (#213) | aff7d47fddf0 |
| 2026-07-07 | terminal | don't forward right-click to the pty — kills the right-click double-paste (FR-01.28) (#211) | f935606768bf |
| 2026-07-07 | terminal | honor Claude's OSC 52 clipboard copy over http; drop the WebUI's own copy machinery (FR-01.28) (#207) | cedfdc7497f2 |
| 2026-07-07 | terminal | clear the WebGL glyph atlas (not just refresh) to heal wrong-letter corruption (FR-01.28) (#206) | 8a516188e541 |
| 2026-07-06 | terminal | redraw-proof copy — Ctrl+C works again after Claude mouse-tracking clears the selection (FR-01.28) (#204) | 7b0347886f5d |
| 2026-07-06 | triage | union delivered-origin state so dismissed items stop reappearing (#203) | b48b83cc4644 |
| 2026-07-06 | projects | cascade-delete a project's tasks on delete (no phantom Unassigned row) (#200) | ff077d696c2b |
| 2026-07-06 | launch | strip paste-artifact quotes from filesystem paths (FR-01.10) (#195) | 3499eac186ab |
| 2026-07-01 | terminal | sync pty width before launch to stop long-title input smear (#194) | 5108524a14f3 |
| 2026-06-30 | security | clear OSV/Scorecard dependency advisories via lockfile-only bumps (#192) | 5c54a121005f |
| 2026-06-30 | terminal | make copy-on-selection opt-in (default off) + single-send paste guards (#186) | c1b0cfa5e4e3 |
| 2026-06-30 | security | suppress 130 Semgrep audit-rule false positives (#183) | f46e91e1ffe1 |
| 2026-06-30 | compliance | reconcile detective-audit B7/D3/G2/H2 post-v0.21.0 (#182) | e3873f2eca81 |
| 2026-06-28 | security | bump 7 dependencies to clear Trivy high+medium CVEs (#180) | fb1d27c3a76f |
| 2026-06-27 | security | harden cmd.exe arg quoting + scope CodeQL to production code (#177) | 9a32dde59ae7 |
| 2026-06-27 | terminal | repaint on WebGL texture-atlas mutation to heal wrong-glyph corruption (#175) | dc14701a3fd0 |
| 2026-06-27 | mobile | stop iOS focus-zoom + equalize modal footer buttons on touch (#174) | f2fe10eb2349 |
| 2026-06-23 | board | drop a dragged card without flipping it back to origin (#170) | 4f8daded5cd1 |
| 2026-06-23 | board | reopen a Done card dragged out of the Done column (#169) | 1b3e0b1ab6d6 |
| 2026-06-22 | terminal | clear idle tab-switch smear with a data-independent repaint (#167) | 17e12a88088c |
| 2026-06-20 | terminal | mobile/touch UX — phone header, key contrast, resume-picker scroll, transition smear (#164) | d5fe3b2ff03e |
| 2026-06-19 | deploy | npm install before build in start + autostart scripts (#163) | 9769bbf20b01 |
| 2026-06-18 | terminal | reconnect embedded terminal WS on tab refocus + client liveness heartbeat (FR-01.28) (#159) | a6ee149a0261 |
| 2026-06-17 | ci | vendored gates fail closed (truncation + corrupt baseline) (#157) | fe55df9c1202 |
| 2026-06-17 | compliance | refresh artifacts for upstream rendering fixes (#153) | 237b5009891c |
| 2026-06-16 | editor | preserve inline HTML links on save (FR-01.34) (#152) | 9b40a50fbbc0 |
| 2026-06-15 | terminal | touch-scroll replicates the mouse wheel so finger-pan scrolls Claude's TUI instead of cycling input history (ADR-133) (#151) | aafba3ea3f98 |
| 2026-06-15 | terminal | faithful replay on narrow read-only re-attach — resize to snapshot dims before write (FR-01.28) (#150) | 9352d5744585 |
| 2026-06-15 | responsive | phone header polish — content-width top-bar dropdown + flat "+ New" drill-down (FR-01.41 follow-up) (#149) | d36dac7df5f1 |
| 2026-06-15 | terminal | trailing repaint after reflow so Claude's input box doesn't break (FR-01.28) (#147) | a46b28e7c674 |
| 2026-06-14 | terminal | repaint embedded terminal on window focus / visibility regain (FR-01.28) (#146) | 0e4953531d86 |
| 2026-06-14 | responsive | tablet-view polish — collapsible rail, bottom safe-area, greedy list title, terminal touch-scroll (FR-01.38) (#145) | c43b16d999dc |
| 2026-06-14 | compliance | reconcile detective-audit D3/G2/H1 (responsive iterates) (#142) | c129493663b4 |
| 2026-06-14 | deploy | self-heal ~/.claude.json at deploy END, not only at Step 0 (#141) | 46722a9ebc4a |
| 2026-06-14 | deploy | self-heal corrupt ~/.claude.json before production restart (#136) | b94445f25231 |
| 2026-06-14 | terminal | strip child-session env so embedded claude writes its transcript (#135) | d2dc75812f3f |
| 2026-06-13 | compliance | correct stale .webui/ path in live spec + regen RTM (#134) | f6c8635baa05 |
| 2026-06-13 | compliance | reconcile post-v0.18.0 detective audit F5 (automerge convention drop) (#131) | 2a3ca37e4008 |
| 2026-06-13 | board | flat campaign card + stop list-view right-cutoff (#130) | 6856ced58765 |
| 2026-06-12 | compliance | reconcile detective audit G2 + H1/H2 (bloat baseline + scope stoplist) (#129) | 7a74ecfbf847 |
| 2026-06-12 | compliance | reconcile post-v0.18.0 detective audit (B7 backfill + G2 scopes) (#127) | f8c13555bf1f |
| 2026-06-12 | triage | route idle-main status flips to the outbox (mirror mark_status) (#124) | 105c92f78b21 |
| 2026-06-09 | terminal | force full-viewport WebGL repaint on scroll to kill table smear | 80226621ea50 |
| 2026-06-09 | campaigns | show live per-step in_progress on the board from loop_state.json | 24284c0d3486 |
| 2026-06-08 | triage | union tracked ∪ outbox in the webui reader + residence-derived status writes | 9b49fe02af68 |
| 2026-06-08 | campaigns | guard against double-launching an autonomous run | f838b2cbb6ce |
| 2026-06-08 | terminal | force full-viewport repaint after replay-drain settle | 5d09bda8afe8 |
| 2026-06-07 | compliance | opt into A5.6 Phase B (a5_phase_b_activated) to clear false-positive | 9e47efa7d6c9 |
| 2026-06-07 | terminal | touch-scroll routes by xterm buffer type (ADR-132) | 22701a8f9a6d |
| 2026-06-05 | campaigns | hide done==total campaigns from the lane (FR-01.33) | bbb353dfb632 |
| 2026-06-05 | compliance | webui audit data/config reconcile — G2 scopes + event FR links (C4) | 835aa4a35f7d |
| 2026-06-04 | campaigns | parse Sub-Iterates table by header + strip MD emphasis | 8ed2bd61e705 |
| 2026-06-04 | security | remediate vitest CVE-2026-47429 (CVSS 9.8) + vitest 4 test compat | fbce02a39b02 |
| 2026-06-04 | ci | gate server type-check and correct the security critical-findings gate | 55f9fbb5a724 |
| 2026-06-03 | smartviewer | preserve frontmatter + line endings in markdown editor round-trip | e7e0b5fd1b24 |
| 2026-06-03 | media | harden Range stream errors + cover start>end 416 (external review) | c9715d40d317 |
| 2026-06-02 | terminal | gate idle-ceiling on client attachment to stop resume data-loss | db3cfa1a9269 |
| 2026-05-31 | taskboard | wire Re-open into TaskCard + repair tests & E2E | b2a3a9c789eb |
| 2026-05-31 | terminal | reap stale WS writer slot via ping/pong liveness keepalive | 17b5a93325d6 |
| 2026-05-29 | transcript | render mode/pr-link/stop-hook events + intent-based scroll detach | 0699fa9e4941 |
| 2026-05-29 | client | clear CTA label-reset timers on unmount (teardown-leak flake) | 1f8fa44c7b3d |
| 2026-05-27 | webui | phase pill no longer derives Build from "Fix"-titled iterates | 719a245af172 |
| 2026-05-27 | terminal | trim routes.ts comment 1 LOC to land at exact baseline | 73452faadce9 |
| 2026-05-27 | terminal | refine ready.ptyReused to hadPriorWriter (atomic snapshot) | 6e0ae5fa71c2 |
| 2026-05-26 | adr | renumber ADR-124 → ADR-126 + remove stray conflict marker | e592b0cd0302 |
| 2026-05-25 | client/terminal | one-finger pan-to-scroll on touchscreens | 6e3d32e5f2fb |
| 2026-05-25 | server/external | tree route honours .gitignore directory-form negations | ffbdcdea0c9a |
| 2026-05-23 | test | retarget doc-sync to follow Phase 0f file-map move | 261f6384e2e8 |
| 2026-05-23 | terminal | refit + refresh on tab activation (render-broken repair) | 75f09ce514cc |
| 2026-05-22 | compliance | G2 stoplist + regen artifacts (bloat from C.2 detector rollout) | abeed8833b4c |
| 2026-05-22 | server | SPA fallback to client/dist/index.html for non-/api GETs | ae4858b26a09 |
| 2026-05-21 | terminal | stop replay-only WS reconnect loop on closed tasks | fea19583a954 |
| 2026-05-22 | triage | Fix-now pre-selects the triage item's project in NewIssueModal | 4fbfe359b2fc |
| 2026-05-19 | inbox | tighten card-internal top padding | e87f55812886 |
| 2026-05-19 | triage | assign new-iterate actionId on promote so launch injects the brief | 6e6d24a58cf3 |
| 2026-05-19 | launch | flatten newlines in task descriptions instead of rejecting them | da9e63b403a1 |
| 2026-05-19 | triage | carry the triage item detail into the promoted task description | 484828cb8d7c |
| 2026-05-19 | scripts | build the client too in start-server-production.ps1 | 8bdfb07c504c |
| 2026-05-19 | actions | emit --name as one cleanly-quoted token via {task.session_name} | 78759fee03d2 |
| 2026-05-18 | launch | carry the persisted task description on every fresh launch | 7cce153d04ed |
| 2026-05-18 | terminal | restore cursor visibility (DECTCEM) in replay snapshots | f2cfd7fcb5b7 |
| 2026-05-18 | terminal | arm one-shot inject guard on a reused pty (survives reload) | 0e850b825dbf |
| 2026-05-16 | build | copy non-TS runtime assets into dist/ | 6ce1a042d76f |
| 2026-05-16 | terminal | convertEol false eliminates left-column scroll smear (Bug B) | 3f87321a091a |
| 2026-05-16 | terminal | replay drain gate eliminates reattach smear (ADR-108) | 0da4701cea6b |
| 2026-05-15 | terminal | replay-snapshot remount smear + reset banner (ADR-104) | 89a133c0154f |
| 2026-05-15 | triage | resolve 500 on Promote/Dismiss/Snooze (lock collision + self-deadlock) | a660f34da85a |
| 2026-05-15 | resume-cta | gate Resume on live JSONL write-time, not embedded-pty signal | 4049a56dd240 |
| 2026-05-15 | task-detail | redirect to task board after closing a task | 0741a6cd163e |
| 2026-05-15 | triage | apply external-code-review fixes missed by PR #17 staging | b2f460d425d1 |
| 2026-05-15 | terminal | Iterate M (Resume CTA active-state) + K v10 (post-replay maintenance) | b62f73e9f453 |
| 2026-05-14 | terminal | post-launch-settle backstop for Resume-click-in-long-mounted-tab (ADR-099 v9) | 005e099a2676 |
| 2026-05-14 | terminal | atlas-corruption workaround completes scroll-during-streaming (ADR-099 v8 + probe) | 1d5cc62695ba |
| 2026-05-14 | terminal | post-mount maintenance for Resume-after-reload (ADR-099 v7) | a09d76f5badd |
| 2026-05-14 | terminal | immediate atlas maintenance on burst-after-quiet (ADR-099 v6) | 000b1b61e1bb |
| 2026-05-14 | terminal | lightweight refresh in alt-screen for stale cursor (ADR-099 v5) | b31834b9b45e |
| 2026-05-14 | terminal | skip atlas-clear in alt-screen buffer (ADR-099 v4) | 1085998f01c6 |
| 2026-05-14 | client | swallow ECONN* in Vite dev WS proxy (ADR-099) | 95366dacd2c0 |
| 2026-05-14 | terminal | conditional atlas clear — skip when terminal idle (ADR-099) | d9a0d683e9f8 |
| 2026-05-14 | terminal | tighten atlas-clear interval + add term.refresh() (ADR-099) | c3979f494429 |
| 2026-05-14 | terminal | periodic + on-scroll clearTextureAtlas workaround (ADR-099) | 7fe9f4166684 |
| 2026-05-14 | terminal | re-emit SGR mouse encoding after snapshot replay (ADR-099) | 980c71304ef2 |
| 2026-05-14 | terminal | WebGL load-order + rescaleOverlappingGlyphs (ADR-099) | b0747d02f070 |
| 2026-05-14 | server | refine new-plain Resume gate — emit --resume when JSONL exists | e5549a5fae9c |
| 2026-05-14 | client | drop liveSession gating — Resume CTA always shows on idle/active | c3f403fcf9e5 |
| 2026-05-13 | server | restore CLAUDE_CODE_NO_FLICKER=1 default (ADR-098 — Claude Code #37283 unresolved) | 84c4045d3b82 |
| 2026-05-13 | server,client | preserve snapshot on pty-death + TaskCard Resume gating (ADR-096) | cf6a8835b50b |
| 2026-05-13 | server,client | Claude TUI flicker env + Resume button gating (ADR-095) | 76828b132d4e |
| 2026-05-13 | client | xterm.js Vorbild-Alignment — convertEol+WebGL+scrollback+proposedApi (ADR-093) | 87e1d55a1470 |
| 2026-05-12 | server | live-pty replay via serialize-on-attach + snapshot-on-detach (ADR-092) | 32ad3f49564b |
| 2026-05-12 | server | mark @xterm/headless fixture as binary; pin LF-normalized size | 508b90fe50fa |
| 2026-05-11 | server | skip disk-scrollback replay for new-plain on WS attach (ADR-086 v0.9.4) | 312549ca171a |
| 2026-05-11 | server | new-plain Resume converges to active state (ADR-085 v0.9.3) | c937225e4ff6 |
| 2026-05-11 | client | embedded-terminal mount-race regressions (ADR-084 v0.9.2) | ca607e8aa4d7 |
| 2026-05-11 | server,test | wire boot-time Trusted-Origin policy into WS upgrade gate (ADR-083) | 7a11eaa579ec |
| 2026-05-11 | cli-compat | use platform-aware path module in selfHealClaudePath | 8ccd0283a986 |
| 2026-05-10 | server | wire SHIPWRIGHT_NETWORK_PROFILE into Trusted-Origin policy | 62104e26c2a4 |
| 2026-05-10 | client | accept MagicDNS hostnames in Vite allowedHosts for tailscale profile | 76b66f5e9415 |
| 2026-05-10 | dev | wire .env.local into both dev-server processes (ADR-082) | c406414844e5 |
| 2026-05-09 | server,build | retire 4 documented tsc baseline errors (ADR-080) | d063dedecc3c |
| 2026-05-09 | client | v0.8.9 — embedded-terminal replay-pushdown so live shell renders at viewport top | 2b54c35a6e64 |
| 2026-05-08 | server,test | v0.8.8 — apply external code-review fixes (gemini + openai) | 3390a30c41f6 |
| 2026-05-08 | server,client | v0.8.7 — apply external code-review fixes (gemini + openai) | fd69a71a7f71 |
| 2026-05-08 | server | v0.8.7 Stage 0 — new-plain `active → idle` when pty is gone (AC-1) | 53bfad0ff067 |
| 2026-05-08 | terminal | v0.8.6 follow-up — scroll xterm to bottom after replay_end | b8ace0903a38 |
| 2026-05-07 | terminal | v0.8.6 Stage 1+2+3 — resize-dedupe kills banner accumulation (AC-2/AC-3); Spec 82 + AC-4 fix | 1d5ce26f52fe |
| 2026-05-07 | client | v0.8.6 Stage 1+2+3 — Spec 82 empirical regression + AC-4 fix | 43b47fc701a3 |
| 2026-05-07 | terminal | v0.8.6 Stage 0 — drop rounded corners on terminal wrapper (AC-1) | 90b2b124964b |
| 2026-05-07 | server | v0.8.5 Stage 3 — new-plain tasks transition to active on pty-up (AC-4) | e557e50d6de4 |
| 2026-05-07 | terminal | v0.8.5 Stage 2 — defensive xterm clear on replay_start (AC-3) | 60b0101224cb |
| 2026-05-07 | terminal | v0.8.5 Stage 1 — remove Ctrl+V handler (AC-2) + Terminal-tab CTA (AC-6) | 1664cbc54e5a |
| 2026-05-07 | terminal | v0.8.5 Stage 0 — visual padding inside dark canvas (AC-1) | 1b8522b070b2 |
| 2026-05-07 | server | v0.8.4 — Trusted-Origin gate honors HONO_HOST + WEBUI_TRUSTED_ORIGINS opt-in | 501e55686414 |
| 2026-05-07 | terminal | v0.8.3 follow-up — FileReader polyfill for jsdom Blob.text() | d0f1da366af2 |
| 2026-05-07 | terminal | v0.8.3 Stage 2 — terminal canvas padding + footer inset | fd7bb0547fcb |
| 2026-05-07 | terminal | v0.8.3 Stage 1 — real Ctrl+V paste via attachCustomKeyEventHandler + clipboard.read | 46a3144e20ef |
| 2026-05-06 | terminal | v0.8.2 follow-up — disclosure null-handling, Show-ignored toggle, live smoke spec 79 | 7ad01688f0de |
| 2026-05-06 | terminal | v0.8.2 polish — Spec 74 modal flake + xterm dark theme + Ctrl+V parity + paste latency + paste-dir migration + replay-only mode | 4003ea0a0ded |
| 2026-05-05 | terminal | post-v0.8 stabilization — scrollback ANSI sanitizer + writer-stuck watchdog | 1620245d570c |
| 2026-05-05 | ui | suppress phase pill for Plain Claude tasks across all 3 surfaces | e713eba02e20 |
| 2026-05-05 | terminal | post-finalization UAT-fold — auto-launch reader→writer race + cumulative session fixes | 1d48845963cf |
| 2026-05-05 | terminal | Codex final-pass fold — Terminal CTA pure tab-flip + AC-16 about-to-run preview | 82b67f534804 |
| 2026-05-05 | terminal | post-Phase-5 review fold — separate Stop terminal action + honest TTL disclosure copy | a64f4f11fdd6 |
| 2026-05-05 | terminal | post-Phase-3 external code review fold (8 HIGH + 4 MEDIUM) | 191d1e31f10e |
| 2026-05-04 | terminal | live-smoke-driven UX hardening (ADR-067 phase 6.2) | f80cb1fb5e34 |
| 2026-05-04 | terminal | post-second-review hardening + integration smoke fixes (ADR-067 phase 6.1) | 55b91f76deb7 |
| 2026-05-03 | terminal | post-code-review hardening (ADR-067 phase 6) | 07146b30c6c3 |
| 2026-05-02 | transcript | persist virtualizer measurements + cold-cache warmup (ADR-066) | 8628745a3e77 |
| 2026-05-01 | transcript | drop null-rendering events upstream of virtualizer (ADR-065) | 9946325c9fa8 |
| 2026-05-01 | transcript | disable browser scroll-anchoring in virtualized branch | fb2c6a902929 |
| 2026-05-01 | transcript | stabilize virtualized scroll-up with stable keys + frame-batched measurement | e8fd466209c0 |
| 2026-05-01 | transcript | render Claude Code task-notifications as a status chip | 789c05b6dab2 |
| 2026-05-01 | webui | clicking a Projects row opens its TaskBoard, not Settings | 322bf22f7da0 |
| 2026-04-26 | webui | TaskList Phase column actually renders the phase | 8a80c27f17e5 |
| 2026-04-26 | webui | phase persists across all launch paths + tighten title regex | c3fdf18a44f0 |
| 2026-04-25 | webui | ProjectContextStrip stops wrapping on narrow modal | 374b6afdd201 |
| 2026-04-25 | webui | unified ParamField alignment + phase fallback on TaskCard | b71869203def |
| 2026-04-25 | webui | opt-in Advanced parameters + initial-prompt preview | 2b6eed163851 |
| 2026-04-25 | webui | skill flags belong in initial-prompt, not as Claude CLI args | 6199f33dd737 |
| 2026-04-24 | webui | hono server — loud bind errors via formatBindError | 061b8f4342a4 |
| 2026-04-24 | webui | dev-restart — computeKillTargets helper, drop hardcoded 5177 | 5bd13af3c149 |
| 2026-04-24 | webui | tasklist-card-width — drop max-w-[90%] so it matches ToolCard | bd8a8e7d8b80 |
| 2026-04-24 | webui | hide last-prompt events from chat — pure noise | 1f5640f38977 |
| 2026-04-24 | webui | system-pill-filter — hide custom-title/agent-name/permission-mode by default | 2884c4fc060c |
| 2026-04-24 | webui | chat-bubble-padding — widen horizontal inset from 22px to 40px | 3912f987d632 |
| 2026-04-24 | webui | status-stuck-on-awaiting-launch — re-launch flips back to active | 0ee0801adf91 |
| 2026-04-23 | webui | tasklist-light-theme — switch TaskListCard from dark to light bg | ffa79f6e22c8 |
| 2026-04-23 | webui | skillcard-and-code-bg — unwrap array content + anthracite code | cc9da2c3dad0 |
| 2026-04-23 | webui | mermaid-render-loop-fix — stabilize ReactMarkdown config identity (real cause was poll-driven remount) | 9a16fd1b2f97 |
| 2026-04-23 | webui | mermaid-flicker-fix — move content-hash memo to DOM dataset for StrictMode resilience | 6c0d1acbdbd6 |
| 2026-04-23 | webui | resume-cwd-prefix — extend cd prefix to legacy buildCopyCommands (Resume/Fork parity with Launch) | 965b4678b1af |
| 2026-04-23 | webui | mermaid-in-markdown — render language-mermaid fences as SVG diagrams | 3dd14290a80d |
| 2026-04-23 | webui | launch-cwd-prefix — shell-aware cd injection so pasted commands run in project root | 822aea49e7a9 |
| 2026-04-23 | webui | cli-flag-fix — command template used --project-root, not a real Claude CLI flag | 6db145051e2b |
| 2026-04-23 | webui | shell-line-continuations — flatten copy command for PowerShell/cmd | 92460ee9dc6a |
| 2026-04-23 | webui | launch-command-wiring — route copied stub command, phase not persisted | 2b0a49992847 |
| 2026-04-20 | webui | omit --session-id on plain resume (CLI 2.1+ rejects the combo) | b9cc1fd639b0 |
| 2026-04-18 | webui/chat | AskUserCard multi-select + notBlocked banner + switch timeout | c67416484d2c |
| 2026-04-18 | webui/chat | UAT round 2 — new-task model, ghost bubble, resume UX, 409 retry | fd9f0014fc6e |
| 2026-04-18 | webui/chat | mid-task model switch UX + spawn indicator + empty-prompt guard | 692af8abf294 |
| 2026-04-18 | webui/e2e | correct TaskDetailPage URL in sub-iterate A spec | 1d571b4c0a85 |
| 2026-04-18 | webui/chat-settings | sub-iterate C — unify model state to concrete CLI ids | 8614ba7784f3 |
| 2026-04-17 | iterate14.14 | post-14.13 bug sweep (4 bugs) | 938dcfd8c5e0 |
| 2026-04-17 | iterate14.13 | send concrete model id + spawn/switch UX indicators | 820c6ce5475c |
| 2026-04-16 | iterate14.10 | opus 4.7 correct id + auto mode CLI mapping + askusercard pause resume | 2f3bed4ccadd |
| 2026-04-16 | iterate14.8.1 | filterbar phase drift + priority removal + modebadge inline | 485c7c203f5e |
| 2026-04-16 | iterate14.8.0 | kanban phase mapping wire-through + sensible defaults | b5ee744ffcbd |
| 2026-04-15 | iterate14.7.0 | task persistence + all-projects view + reload state | 49df59a97d44 |
| 2026-04-14 | webui,shared | iterate 12.0b — zombie-task reconciliation | 0171ba7eeb3a |
| 2026-04-14 | webui,plugins | revert inbox filter to latest-pending + expand phase dropdown | 8610bff5283c |
| 2026-04-14 | webui | drop /think slash prefixes — Claude CLI 2.1.1 removed them | 047b15016832 |
| 2026-04-14 | webui,iterate13.1 | suppress markdown fallback after resolved AskUserQuestion | 02a31296db99 |
| 2026-04-14 | webui,iterate | iterate 11.3 — first-pending inbox + replay timestamps + iterate-aware handoff | 31368610dec1 |
| 2026-04-13 | webui | inbox shows latest pending per task (revert iterate 11.1 zombie filter) | 8d3653fd40f5 |
| 2026-04-13 | webui | inbox dedupe by normalized question + zombie-task filter (ADR-024) | 16c338e09bee |
| 2026-04-13 | webui | revert iterate-7 tool_result stdin + inbox filter + model selector + finalization verifier | 1bf0c51f9700 |
| 2026-04-13 | webui | lock concurrent JSON writes (projects, pids, inbox, settings) | bd2c6bedceb3 |
| 2026-04-13 | hooks | filter shipwright runtime-artifact dirs from drift check | add0234c0fe6 |
| 2026-04-13 | webui | inbox projectId + chat-history replay + collapse AskUserQuestion noise + model/effort wire-through | 22d7cdc22091 |
| 2026-04-13 | webui | persist task_cancelled/work_completed/task_updated to events.jsonl | 6739e9db6989 |
| 2026-04-13 | webui | inbox answers send tool_result block + immediate Thinking + plugin scope + ADR budget | db0cc2f20bce |
| 2026-04-13 | webui | TaskHeader redirects to kanban board after Close/Delete | bcf8f06bed03 |
| 2026-04-13 | webui | fatal startup errors (EADDRINUSE) must exit for tsx watch to retry | 3c9e54fe2ed0 |
| 2026-04-13 | webui | reset displayContent per turn + inbox id=toolUseId + dev-restart helper | f12eb542ef4a |
| 2026-04-13 | webui | correct AskUserQuestion schema + orange accent + thinking label + restart note | f1abc39bbe6d |
| 2026-04-13 | webui | kill chat duplication at the root + AskUserCard redesign + classifier tiebreak | dc85a3c6b6a1 |
| 2026-04-13 | webui | AskUserQuestion card renders schema + dedupe double-render | a57207672764 |
| 2026-04-13 | webui | tool call cards transition Running→Done in place | 685b38f7e1e3 |
| 2026-04-13 | webui | phase dropdown now authoritative in both start paths | bc09bc21949f |
| 2026-04-12 | webui | compact task header + tighter chat top padding | 5de4d85950d7 |
| 2026-04-12 | webui | permission popover closes on select, user bubble darker | 00e1b7b68307 |
| 2026-04-12 | webui | white claude cards, grey user bubble, VS Code permission modes | 237cf5a294d3 |
| 2026-04-12 | webui | persistent Claude process via --input-format stream-json | bf3dbe908c0d |
| 2026-04-12 | webui | flat chat, markdown tables, earlier streaming indicator | 11e49c6c3e0e |
| 2026-04-12 | webui | chat rendering matches mockup 11 — avatars, tool tiles, no horizontal scroll | 8d292026dbbb |
| 2026-04-12 | webui | interactive chat via re-spawn with --resume | 60b5d99a770b |
| 2026-04-12 | webui | task lifecycle events — start transitions kanban status, exit completes task | 0dd81bfdb608 |
| 2026-04-12 | webui | kanban columns scroll vertically when tasks overflow | 7b924be9116b |
| 2026-04-12 | webui | add min-h-0 to enable scroll on kanban board container | 3136b3e964bf |
| 2026-04-12 | webui | enable page scrolling when tasks overflow viewport | 080a01c0c68f |
| 2026-04-12 | webui | bridge hardening — cross-platform stability | b8e2dbe12fc6 |
| 2026-04-12 | webui | bridge working — Claude CLI spawns, responds, files created | 402eb0008131 |
| 2026-04-12 | webui | CLI prompt sends title+desc, server crash fix, Windows auto-start | c446982e6e8a |
| 2026-04-12 | webui | test phase — title/desc split, autonomy refactor, model display, start button | 7482bf6bfeab |
| 2026-04-11 | webui | PATCH URL, card menu Close+Delete, chat error handling | 626f875c71f5 |
| 2026-04-11 | webui | task creation ENOENT fix + project delete button | d4b16374c0d5 |
| 2026-04-11 | webui | task creation works, project dir initialized, keyboard shortcut fixed | 00f666985ee7 |
| 2026-04-11 | webui | task creation resilience + install.sh + guide + CRUD tests | 7cb20c13adad |
| 2026-04-11 | webui | UI test findings — logo, naming, wizard, shadows, dropdown, shortcuts | acf0d9575a91 |
| 2026-04-11 | e2e | use precise locators and handle backend-absent state | c9628b1d1d21 |
| 2026-04-11 | webui | resolve visual mockup deviations and 10 dead-write persistence gaps | 2fb62940177a |
| 2026-04-11 | server | replace __dirname with ESM-compatible import.meta.url | db137a78054b |

### Features (feat) — 304 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-12-03 | inbox | a watcher's proposed answer and the Watched by control (assistant-sessions 12) (#671) | 9562460c724c |
| 2026-12-03 | org | messages between assistants on the pages and as Inbox items (assistant-sessions 7) (#669) | 0cb3f81621fc |
| 2026-12-03 | learnings | edit and remove learnings lines through the Leadwright CLI (campaign assistant-sessions 14C) (#670) | 7803f9d82047 |
| 2026-12-02 | org | Approve, Decline and Discuss on assistant items (campaign assistant-sessions 14D) (#668) | a24811adea86 |
| 2026-12-02 | org | assistant Edit dialogs (campaign assistant-sessions 9B) (#667) | 704b03c6ab4d |
| 2026-12-02 | assistant-answer | watcher answer route (campaign assistant-sessions 11) (#666) | 52e1ab292ff3 |
| 2026-12-02 | board | task state, tags, search + filters; fix edit-dialog typing; faster triage (#665) | e38b150997c3 |
| 2026-12-02 | assistant-sessions | start contract, live-test gate, plain-http guard (4A3) (#659) | 7b6eeb375110 |
| 2026-12-02 | org | approvals, assistant items in the Inbox and the trust switch (campaign assistant-sessions 6) (#658) | 365c9be149d9 |
| 2026-12-02 | org | new assistant wizard through the Leadwright CLI (campaign assistant-sessions 9A) (#657) | f52fc04d4328 |
| 2026-12-02 | assistant-start | launch once across browser attach; liveness and interrupted state (campaign assistant-sessions 4A2) (#656) | 1acdb51874f8 |
| 2026-12-02 | org | fold an assistant's learnings and remind in the Inbox (campaign assistant-sessions 10) (#654) | 61fd2dad68e8 |
| 2026-12-02 | org | Org page tree, archived assistants and restore (campaign assistant-sessions 14A) (#655) | f06eb2862e14 |
| 2026-12-01 | assistant-start | start route for Leadwright assistant tasks (campaign 4A1) (#653) | 03e214463689 |
| 2026-12-01 | org | read-only assistant page (campaign assistant-sessions 14B) (#652) | c644ffb509ea |
| 2026-12-01 | org | freeze legacy Leadwright writes; Leadwright CLI client and operator-route guard (campaign B2) (#651) | ae407786f363 |
| 2026-11-30 | org | read assistants from leadwright.json, gate Leadwright features on it (campaign B1) (#649) | f4c5f7fbf721 |
| 2026-11-30 | reminders | a missing reminder tool is a quiet setup state, not a fault (#646) | 68e55b63995a |
| 2026-11-30 | board | whose session - one purple assistant pill per card (AS-3) (#641) | 18eb76a75ca7 |
| 2026-11-28 | org | show the operator's own words a lead cites, and the learning label (#637) | 6b03b3c66995 |
| 2026-11-28 | org | keep rejected lead decisions and their reason (#636) | 8ccd6bcb9a56 |
| 2026-11-28 | org | read file-line and journal-event evidence pointers (#635) | b96c256e7d55 |
| 2026-11-24 | org | read the lead's evidence quote from the Evidence line (#631) | 0e257988d7a4 |
| 2026-11-24 | org | harden proposal decisions - guard, own audit record, stale-entry check, text rules, skipped entries (#629) | 7078583e2e25 |
| 2026-11-23 | org | edit the proposed line before countersigning (W4) (#627) | b4a21d105c8d |
| 2026-11-23 | org | reject a proposed entry with an audit record (W3) (#626) | 9aaca5892f45 |
| 2026-11-23 | org | structured proposal view - line, lead, beat, evidence and each quote (W2) (#625) | 26cb64d654d4 |
| 2026-11-23 | reminders | mail and timer with repeat suppression (W4) (#621) | bdda219b78a1 |
| 2026-11-22 | inbox | reminders in the Inbox (W3) (#620) | e36287334f83 |
| 2026-11-22 | inbox | Inbox in the Triage look - compact rows, filter bar, detail dialog (W2) (#619) | 8e868e24cb47 |
| 2026-11-22 | reminders | server bridge to the Shipwright reminder CLI (W1) (#618) | e47df3f3e8cd |
| 2026-11-18 | triage | project dropdown independent of the Board filter (#611) | 7bab445d9b71 |
| 2026-11-13 | inbox | Triage look for the Inbox, with foldable and reorderable project groups (#604) | d72a18341ae4 |
| 2026-11-13 | triage | one orange behind-origin alert with hover/tap popover, darker severity legend (#603) | 3972d95af42e |
| 2026-11-13 | triage | round severity number on the right, fixed action zone, row bars, summary pills (#602) | 45da1e17f92a |
| 2026-11-12 | triage | project lanes of rows with copyable IDs and reorderable lanes (#598) | 509ee4097dfb |
| 2026-11-11 | triage | card + detail dialog use the New Task sheet look; equal-height cards (#594) | 7cf80dfa3c60 |
| 2026-11-10 | actions | pre-checked boolean params + fixed flags in slash_command (#589) | ed44d09bcaa7 |
| 2026-11-09 | triage | polish round 3 — distinct help texts, shared pills, multi-column cards, calmer detail dialog (#588) | 8e08030337c1 |
| 2026-11-09 | triage | Fix now remembers its task; Dismiss asks for a reason (#587) | fc21e31cd5ee |
| 2026-11-09 | triage | redesign the Triage page to match the Board (#586) | d1aa5209c982 |
| 2026-11-07 | events | read the plugin's drop-files layout and bullet drops (events-drop-files S1 + S5b) (#581) | 2db6980308de |
| 2026-11-05 | actions | add {task.slug} and {task.short_id} command-template placeholders (#578) | 32ba62825a8f |
| 2026-11-04 | standalone | plain Claude only without an actions.json (#575) | 5b875a16eec2 |
| 2026-11-04 | standalone | hide Intent Wizard, Grade it and Stack Profiles; New task opens its dialog (#574) | c83fa6e67994 |
| 2026-11-02 | mission | visual polish - one row size, lifted Info cards, smaller chat, shared columns, Agents pill row (#563) | 1713b11e507a |
| 2026-11-01 | terminal | clickable file paths in the embedded terminal open in the Smart Viewer (#562) | d0e890708649 |
| 2026-11-01 | mission | phone Agents sheet, 44px touch targets and a11y/motion guards (V9) (#561) | 6eaef265b5ad |
| 2026-11-01 | mission | subrunner real answer, agent chips, Agents window polish and chat-style transcript (V3) (#560) | d7e4cf48d136 |
| 2026-11-01 | task-detail | Files & Terminal shared tree and Info/Viewer sidebar in the head band (V8) (#559) | dd90422deac1 |
| 2026-11-01 | mission | hand-back card, Run result card and subrunner row (V2) (#557) | 3455fb772e06 |
| 2026-10-31 | mission | info sidebar cards, clickable Outputs, chat file chips, outside-project viewer header (V6) (#558) | b314e6223a69 |
| 2026-10-31 | viewer | wrap code lines by default with toggle, 13px code (V7) (#556) | 63e7efa0ce15 |
| 2026-10-31 | server | read session-evidenced files outside the project (V4) (#554) | 127d97a4e433 |
| 2026-10-31 | client | flat file tree with Copy Path / Copy Relative Path menu (V5) (#555) | 31fdbffb39c1 |
| 2026-10-31 | mission | chat readability, full messages, spacing, tables, teal links (V1) (#553) | 1da477ef0318 |
| 2026-10-30 | mission | desktop-app style chat and clean answered-question cards (#549) | 24d0520601de |
| 2026-10-30 | mission | agents window with tree, prompt, answer and subagent transcript (#548) | c2a2c42cd7e4 |
| 2026-10-30 | mission | right info sidebar (M3) (#547) | c9003b7db528 |
| 2026-10-30 | mission | read-only session-info data layer (M2) (#546) | d0cd3bab8799 |
| 2026-10-30 | mission | no error cards in the Mission feed; compact subrunner link (M1) (#545) | 59d90904dcaf |
| 2026-10-30 | projects | keep webui data out of repos by default; shared is the opt-in (#544) | a35305a266b9 |
| 2026-10-30 | settings | Standalone view hides Triage and Ship's Log (#543) | 06bd3a4909ce |
| 2026-10-29 | projects | standalone mode - register a repo the webui never writes to (#542) | 7237a43b865f |
| 2026-10-29 | inbox | list guided-mode phases paused at a decision gate (#540) | 6d7bf7209100 |
| 2026-10-26 | wizard | profile-first Intake contract and live Adopt rows (#536) | 1599e153c9d5 |
| 2026-10-25 | preview | Preview for custom stack profiles and live Adopt profile row (#535) | 8711ef05fa7f |
| 2026-10-25 | settings | list, check and create custom stack profiles; offer them in the Intent Wizard (#534) | 9b5dce7f2ea5 |
| 2026-10-23 | smartviewer | render HTML files, compact task header, terminal links in new tab (#532) | a42d41a130e9 |
| 2026-10-10 | ui | phone Task Detail polish, keyboard fit, home-screen icon, tighter Triage (#522) | 8c1556f3b5a0 |
| 2026-10-08 | pr-review | switch the PR-review gate default model to Claude Haiku 5.5 (#505) | 5c09c2340e85 |
| 2026-10-01 | deploy | opt-in HTTPS over the tailnet via tailscale serve (#500) | f166338fcf4a |
| 2026-09-29 | campaigns | show the dependency graph and launch ready steps from the campaign card (#495) | bde54bc6c592 |
| 2026-09-26 | webui | Mission tab subrunner visibility + feed polish (#483) | b03817a85783 |
| 2026-09-23 | webui | Codextender integration mode for Codex-runtime tasks (#480) | 36168d56152e |
| 2026-09-20 | webui | live Codex model catalog for the New Iterate launch form (#477) | 19ddf6a49119 |
| 2026-09-19 | webui | Codex model-tier override — free-text implementation model + read-only reviewer identity (shipwright#771) (#471) | e589b8668e2f |
| 2026-09-16 | — | Codex CLI as an alternate task runtime (Codex Light) (#466) | 31c8cce07297 |
| 2026-09-09 | mission | per-AC test coverage view on the Tests artifact (#458) | 924331be2762 |
| 2026-09-09 | leadwright | add vendored-schema drift check against a real checkout (#457) | 5ccd8165e3f4 |
| 2026-09-09 | board | gate leadwright board affordances on org-chart presence (#453) | 1b8a1fbb36eb |
| 2026-09-08 | org | Lead Inventory page — beats, authority ladder, needs-you (FR-01.71(G)) (#451) | 452f94d5d518 |
| 2026-09-08 | inbox | add terminal escape hatch to lead-question card (#447) | c452b8f999e2 |
| 2026-09-07 | org | guided lead-setup wizard gated on leadwright's real preflight verdict (#442) | 821bc205c02a |
| 2026-09-07 | compliance | autonomous FR-level layer promotion, bind-and-promote (w5) (#440) | e6a453c885ce |
| 2026-09-07 | compliance | accept test-traceability manifest schema v4 (AC-scoped @covers) (#439) | 543b6da02c97 |
| 2026-09-07 | ci | CI regenerates and diffs the requirement-test traceability manifest (#434) | 4dc78c65eb5b |
| 2026-09-06 | org | cross-lead activity timeline (merge every lead's audit log) (#432) | 2f3eb3f7a4a4 |
| 2026-09-06 | org | countersign decisions-proposed.md from the browser (#431) | d4b3746a68f9 |
| 2026-09-06 | org | surface lead staleness + open beat-register findings on the org card (#426) | 16993fa68de6 |
| 2026-09-05 | nav | collapsible desktop sidebar + plugin/webui versions on Diagnostics (#423) | dd7857d77c9f |
| 2026-09-04 | org | relabel lead-card spend as consumed, surface measurement gaps (FR-01.71) (#419) | dfe80bc0c668 |
| 2026-09-03 | org | wire useOrgThreads to leadwright's real round store (FR-04.42) (#413) | 424ba0201ab2 |
| 2026-09-03 | board | claim chip + filter, keyed on claimedBy not state (FR-04.22) (#412) | 1cfcaa4d5b48 |
| 2026-09-02 | board | add lead-agent board surface (Bot/BellDot filters, card expander, glyph) (#411) | 0e8467acfd83 |
| 2026-09-02 | inbox | add lead_question kind for leadwright follow-up answers (#410) | 38aa3c068f1d |
| 2026-09-01 | org | render per-card conversation thread on the Org page (FR-04.42) (#409) | 9f5cb3d1a8a9 |
| 2026-09-01 | ci | add npm trusted-publishing workflow (OIDC) on stable v* tags (#404) | 23fbba76ee94 |
| 2026-09-01 | shipslog | add Documents panel — Requirements/Iterate/Agent Docs/Compliance links (#403) | 4c5d3c107b5b |
| 2026-08-29 | triage | clickable file references open a side-by-side viewer (#395) | 8e074f79746a |
| 2026-08-26 | org | add Org page for AI-lead overview (FR-01.71) (#391) | 943c4ada8a7a |
| 2026-08-25 | mission | restore a turn's own words beyond the headline in the activity feed (#387) | a519801c6405 |
| 2026-08-21 | mission | real transcript content for all nine activity-feed card kinds (#377) | 9cdcec65d7e4 |
| 2026-08-18 | external | org-route beat-register release, last-run staleness, open-register finding (#376) | 926607393d81 |
| 2026-08-17 | external | leads org route (host+secret gated /api/external/org/*) (#373) | 6fbff7995106 |
| 2026-08-17 | external-api | PATCH poFeedback, POST leadParentTaskId, GET ?tag= filter (#371) | 64cfc6b77875 |
| 2026-08-13 | mission | restyle Mission middle card + fix mobile visual regressions (#366) | 7f14049e5b23 |
| 2026-08-13 | changelog | declare published package manifests for release version-sync (#365) | e7a2de4f777b |
| 2026-08-11 | mission | make artifacts traceable (#362) | 8454b11976bf |
| 2026-08-10 | iterate | surface model tiers at run start (#360) | 142108e18ff0 |
| 2026-08-10 | model-config | surface effective model tiers (#358) | c4100ae525b3 |
| 2026-08-08 | triage | view-only filters, two-level sort, and a Parked filter (#350) | 2b16b654e24a |
| 2026-08-05 | triage | surface parked items in a Deferred section (monorepo P2.03 parity) (#348) | e4ca6cd7800c |
| 2026-08-03 | mobile | prioritize terminal work mode (#346) | 92494953ddba |
| 2026-08-02 | security | pin the Semgrep scan-scope and inline-suppression sets, and narrow the build-script exclusion (#344) | b452789da7e7 |
| 2026-08-02 | ci | run the bootstrapper's checks in CI and pin the live marketplace contract (#345) | 15531d06c498 |
| 2026-07-30 | security | make the accepted-risk register a build gate, vendored and drift-guarded (#332) | 47178d49378b |
| 2026-07-23 | mission | scroll the artifact viewer in its card, with a Pop out to read it larger (FR-01.66) (#322) | d39c2bbaf241 |
| 2026-07-23 | first-contact | dedicated First Contact hero at the empty-registry root (FR-01.51) (#321) | eb6e7c230100 |
| 2026-07-23 | external | make the guided Intent Wizard the front door of every create surface (FR-01.51) (#320) | e830fa79b16d |
| 2026-07-22 | mission | show what the reviews actually found (FR-01.66) (#316) | c84252694a0f |
| 2026-07-22 | mission | tell the story in the middle card instead of tailing the log (FR-01.66) (#314) | 5059b47a9840 |
| 2026-07-20 | mission | guard the traceability manifest reader against an unknown-newer schema_version (FR-01.66) (#301) | f2bffb7082d3 |
| 2026-07-19 | mission | native pipeline + campaign artifacts, and a Mission tab that stops hiding itself (FR-01.66) (#296) | 909855ffa43a |
| 2026-07-19 | mission | Tests · Review · Decisions artifacts for a standalone iterate (FR-01.66) (#295) | 0f9a9788ba4b |
| 2026-07-19 | mission | context-aware artifacts for a standalone iterate — Spec · Requirement · Commit (FR-01.66) (#292) | 66e275ae3335 |
| 2026-07-17 | ui | beige forms, one standard button, aligned Files pane, Ship's Log sessions (FR-01.59/60) (#284) | e3c7a1323f85 |
| 2026-07-17 | mission | six lifecycle stages (Analyze…Merge) + autonomous-campaign progress (FR-01.67) (#283) | 55cd053088cd |
| 2026-07-17 | mission | live plain-language Mission view from the JSONL — summary · stage · artifacts (FR-01.66) (#282) | 41f9f5920d10 |
| 2026-07-17 | command | glass command palette + keyboard map + density + optimistic UI (A21, FR-01.65) (#281) | 4beaf596f6c9 |
| 2026-07-17 | motion | motion primitives + prefers-reduced-motion final-state contract (A20, FR-01.64) (#280) | 7e8c97c56039 |
| 2026-07-17 | inbox | honest terminal fallback — jump to the task's terminal to answer, no pty write-path (A19, FR-01.63) (#278) | 3ad83f920667 |
| 2026-07-17 | files-terminal | three-card Files & Terminal — glass · beige · glass around a byte-identical pty (A18, FR-01.62) (#277) | 82f8eb7c3767 |
| 2026-07-17 | board | launch state machine — visible + recoverable campaign/task launch failures (A17, FR-01.61) (#275) | 9f7910013bcb |
| 2026-07-17 | shipslog | Ship's-Log project home — Captain's Drawer · logbook · scoped iterate (A16, FR-01.60) (#274) | cf7657ba4472 |
| 2026-07-17 | projects | Ship's-Log gallery — grade · runs sparkline · last-proof (A15, FR-01.59) (#273) | a4564eb613f4 |
| 2026-07-16 | design-gate | design gate as the Mission three-card view (FR-01.58, A14) (#272) | c3660d6f3f3a |
| 2026-07-16 | mission | three-card Mission Control shell - top row, segmented tabs, equal-height glass cards, scrim removed (A13, FR-01.57) (#271) | 70b96d6d20d8 |
| 2026-07-16 | mission | Operation card — derived verdict + narrator mission line + curated proof summary (A12, FR-01.56) (#270) | 080d993721f0 |
| 2026-07-16 | mission | "The Record" rail + artifact panel + instruments (A11, FR-01.55) (#269) | 15a6047e1d2f |
| 2026-07-16 | mission | deterministic event -> plain-language narrator library (A10, FR-01.54) (#268) | 9564223a7c82 |
| 2026-07-16 | wizard | read-only Grade door server route + real render (FR-01.53) (A09b) (#267) | 6b03299b109e |
| 2026-07-16 | wizard | wire New + Adopt doors to real create/launch + data contract (A09a, FR-01.52) (#266) | 8fbc0a4e234b |
| 2026-07-16 | wizard | guided three-door Intent Wizard + real readiness gate + honest grade (A08, FR-01.51) (#264) | 360db05a95ed |
| 2026-07-16 | ui | plain-language glossary + teaching empty states + JIT tooltips (A07, FR-01.50) (#263) | 0dd705c3df94 |
| 2026-07-16 | bootstrapper | npx @svenroth-ai/shipwright — one install & update surface (A06, FR-01.49) (#262) | b00b9f5231d6 |
| 2026-07-15 | design | Weather-Deck design system — tokens, scene layer, glass, AA contrast ladder (FR-01.48) (A03) (#259) | 84559169302f |
| 2026-07-15 | runs | per-run data join + read-only /runs, /grade-trend endpoints (FR-01.47) (#258) | 51e447ebebc5 |
| 2026-07-15 | events | tracked event-log reader + read-only /events endpoint (FR-01.46) (#257) | 40230470550d |
| 2026-07-10 | design-gate | host emitted mockup viewer + write round feedback (FR-01.45) (#221) | 4fd7f10e2d62 |
| 2026-07-09 | board | campaign-like single-session pipeline card (campaign W3) (#219) | 525bca8b2d8f |
| 2026-07-09 | pipeline | single-session master-launch mechanism (campaign W2) (#218) | 8d69b7b94d4d |
| 2026-07-09 | run-config | mode-aware config + SHIPWRIGHT_WEBUI marker (campaign W1) (#217) | 2ff8b65fc299 |
| 2026-07-08 | board | default Task Board + List to Last Modified (newest first) (#216) | 9cb9b248f15e |
| 2026-07-06 | terminal | light/dark appearance mirroring Claude Code + truecolor (FR-01.44) (#201) | 190582200464 |
| 2026-07-06 | external | collapse create-dialog area below Description into a gray "More options" section (#198) | 80ab31fb48b4 |
| 2026-07-06 | scripts | add macOS/Linux production rebuild+restart scripts (#197) | f3d2e3dbf59f |
| 2026-06-30 | compliance | propagate Control-Grade honesty gate + anchors + native Scorecard (#189) | 9487fa864208 |
| 2026-06-30 | compliance | per-project Grade badge + detail modal in the Command Center (FR-01.43) (#184) | ba5d3be7699d |
| 2026-06-23 | terminal | runtime renderer override to A/B-isolate the WebGL smear root cause (diagnostic) (#171) | 5d042e5e5f74 |
| 2026-06-18 | board | drag-and-drop task columns, decoupled from session state (#158) | 896e4d57ca2b |
| 2026-06-15 | responsive | mobile/tablet layout polish — header, list, projects, sidebar, board (FR-01.41) (#148) | adc72bb082df |
| 2026-06-14 | settings | actions.json upload in project edit modal + upload-route fix + Launcher card removal (FR-01.40) (#143) | 5d7f914e634d |
| 2026-06-14 | responsive | phone view (<768px) — sidebar drawer, on-screen terminal key bar, table/modal reflow, iOS safe-area (FR-01.39) (#140) | bee6e174c0b1 |
| 2026-06-14 | responsive | tablet view (≤1023px) — rail sidebar, board swipe carousel, compact task-detail tabs (FR-01.38) (#139) | e9dee2975c5a |
| 2026-06-12 | campaigns | manual dismiss/restore for board cards (FR-01.33) (#126) | b64329dec8c4 |
| 2026-06-11 | actions | custom-action slash_command fuses description into launch prompt | 6779d940f90b |
| 2026-06-11 | campaigns | project board status from tracked events.jsonl (FR-01.33) | d456a80371b9 |
| 2026-06-10 | triage | pending-delivery badge for outbox-only items (FR-01.30, parity-gated vs triage_cli --json) | 0d9cfbeb9ad3 |
| 2026-06-04 | campaigns | one-click Launch (Cx) for a single campaign sub-iterate | ca5797bd7b5d |
| 2026-06-04 | smartviewer | add formatting toolbar to the markdown editor | 750f0fb0c23f |
| 2026-06-03 | triage | Start Campaign action — draft→active + board nav (FR-01.33, ADR-148) | 2a2dd784179a |
| 2026-06-03 | board | autonomous campaign launch action on the Campaigns lane (FR-01.34) | 3c75911eed26 |
| 2026-06-03 | smartviewer | in-app Markdown rich editor + first project-file write surface (FR-01.34) | c3ef2380dce4 |
| 2026-06-03 | smartviewer | inline video playback via Range-streaming /media route | a7f658063394 |
| 2026-06-03 | board | filter Campaigns lane on producer-owned lifecycle status (FR-01.33) | 26332ef12bcf |
| 2026-06-03 | board | collapsible campaign cards + height-capped lane (FR-01.33) | 3fba27e1e239 |
| 2026-06-02 | board | project-first create-menu cascade in All-Projects view | a927774846e0 |
| 2026-06-02 | board | read-only Campaigns lane on the Task Board (FR-01.33) | f8e516683342 |
| 2026-05-31 | taskboard | add Re-open to the TaskDetailHeader menu (symmetry with Move to Backlog) | 2e0161f4b4a9 |
| 2026-05-31 | taskboard | re-open a done task back to the Backlog | 63d61c738a90 |
| 2026-05-31 | — | open SmartViewer pop-out in a centered in-app modal | 33d83550332f |
| 2026-05-30 | smartviewer | in-pane cross-file doc-link navigation (AC8) | b1bbb34cd079 |
| 2026-05-30 | smartviewer | document-grade markdown rendering + pop-out | 1d091bec9c87 |
| 2026-05-30 | transcript | show PR open/merged status badge + bubble-size PR cards | 21efb45f65b4 |
| 2026-05-25 | bloat | Campaign A.defense twin — pre-commit + CI + baseline | 5f7d6b965457 |
| 2026-05-23 | terminal | auto-focus xterm on tab activation | 3805e025b117 |
| 2026-05-23 | terminal | VS Code-aligned selection + copy-on-select + mouse-mode hint | aefa9e39b069 |
| 2026-05-21 | triage | Fix-now opens NewIssueModal; namespace 4 phase slashes | b9f975f66b37 |
| 2026-05-20 | triage | render launchPayload + Fix-now copy CTA (iterate B) | 290263e9e694 |
| 2026-05-19 | inbox | render markdown in text_question cards + fade-clip long bodies | ada164667377 |
| 2026-05-19 | inbox | surface waiting terminal pickers + focus terminal on Inbox click | 44c191400745 |
| 2026-05-18 | terminal | keyboard copy/paste with multi-line paste fidelity | 51261a043db3 |
| 2026-05-18 | taskdetail | default the Description block to collapsed | 868adcc0d539 |
| 2026-05-18 | tasks | add Edit Task dialog with lifecycle-gated field editability | 43f21193de84 |
| 2026-05-18 | taskboard | move In-Progress tasks back to the Backlog column | 3a15f7796460 |
| 2026-05-16 | resume-cta | always-available Resume, one-shot inject guard, menu copy actions | f606f54f93fa |
| 2026-05-15 | taskboard | project-identity pill on TaskCard meta row | b36566de6221 |
| 2026-05-15 | inbox | surface plain-text awaiting-user questions | 03250be9fd07 |
| 2026-05-15 | triage | WebUI Triage Tab + Promote bridge (FR-01.30, ADR-101) | eb2fc99329f6 |
| 2026-05-14 | lead-foundation | add 13 optional ExternalTask fields for leadwright Phase 1 | fc52b87f7bff |
| 2026-05-13 | wizard | render stack-profile step dynamically from /api/profiles | 920d2cade75f |
| 2026-05-14 | server,client | introduce altScreenActive — hide Resume while TUI is foregrounded | 305c9b10f5e0 |
| 2026-05-14 | client | surface Resume CTA on state=active when pty is gone | b9daf4e13d76 |
| 2026-05-11 | server,client | replay_snapshot envelope + flag flip + snapshot-store hardening (ADR-089) | 2c83152e2b99 |
| 2026-05-11 | server | wire @xterm/headless mirror behind feature flag (ADR-088 Iterate A) | ac028fbb637b |
| 2026-05-10 | dev,build | SHIPWRIGHT_NETWORK_PROFILE env-flag for dev-server bind security (ADR-081) | f28befd7bd32 |
| 2026-05-08 | server | v0.8.8 — new-plain Resume fix + cli-compat robustness | 96d52aa7ac95 |
| 2026-05-08 | client | v0.8.7 Stage 3 — historical-shell-sessions footer (AC-4) | f197c39ee0f8 |
| 2026-05-08 | server | v0.8.7 Stage 2 — replay-time PowerShell-banner-burst collapse (AC-3) | d61c0883bb9f |
| 2026-05-08 | server | v0.8.7 Stage 1 — shell-stopped marker on pty kill (AC-2) | db1ee886cf2a |
| 2026-05-07 | server | HONO_HOST opt-in for non-loopback backend bind (default = loopback) | 777ebbd7ed3a |
| 2026-05-07 | client | VITE_HOST opts dev server into LAN/Tailscale binding | b1e43d8aa8f1 |
| 2026-05-05 | terminal | privacy disclosure footer + Spec 74 e2e (ADR-068-A1 phase 5) | 1ab6b01c1132 |
| 2026-05-05 | terminal | DELETE cascade + Close-task-kills-pty + Clear-history modal (ADR-068-A1 phase 4) | 13ab3c78e144 |
| 2026-05-05 | client | auto-launch via LaunchCoordinator + WS data-frame (ADR-068-A1 phase 3) | 338ebb60b5a1 |
| 2026-05-05 | terminal | pty integration + WS replay flow with pty.pause/resume (ADR-068-A1 phase 2) | 373db3036572 |
| 2026-05-05 | terminal | ScrollbackStore foundation — disk-backed scrollback (ADR-068-A1 phase 1) | e4215f36aa31 |
| 2026-05-03 | terminal | Spec 73 + Spec 35 carve-out + CLAUDE.md / doc-sync (ADR-067 phase 5) | bc9d618abbd8 |
| 2026-05-03 | terminal | image-paste flow + .gitignore toast (ADR-067 phase 4) | 52de71827aa3 |
| 2026-05-03 | client | TaskDetail Toggle-Tab + Launch-Flow integration (ADR-067 phase 3) | b3f10797d7d4 |
| 2026-05-03 | client | EmbeddedTerminal + useTerminalSocket (ADR-067 phase 2) | 6ec170fb5ae8 |
| 2026-05-03 | terminal | pty-manager + WebSocket route foundation (ADR-067 phase 1) | 5f9a3020d15d |
| 2026-05-01 | server | generate .code-workspace on project onboarding | 2dd51efd1622 |
| 2026-05-01 | webui | wizard Advanced step accepts an actions.json upload | 64e6c1d97023 |
| 2026-04-30 | webui | upload + reset .webui/actions.json from Settings | 631ddfae4ea4 |
| 2026-04-27 | webui | clickable Master TaskCard children navigate to shadow TaskDetail | eac51e844d95 |
| 2026-04-27 | webui | e2e + docs for multi-session run-orchestrator (sub-iterate 7/7) | af107de4e0d4 |
| 2026-04-27 | webui | Continue Pipeline menu entry + modal (sub-iterate 5/7) | 40586563755a |
| 2026-04-27 | webui | MasterTaskCard + Pipelines lane on TaskBoard (sub-iterates 4+6) | 000c4f37b81f |
| 2026-04-27 | webui | client lib + hooks for v2 run-config + Continue Pipeline (sub-iterate 3/7) | c46f72f02033 |
| 2026-04-26 | webui | phase-task launch path with server-side verification (sub-iterate 2/7) | ac0ee8d8ccb1 |
| 2026-04-26 | webui | read shipwright_run_config.json schemaVersion 2 (sub-iterate 1/7) | 2ca23733cb57 |
| 2026-04-26 | webui | support custom action ids from .webui/actions.json | 56cb4357773d |
| 2026-04-25 | webui | plain Claude session as separate icon-button | be41584371c8 |
| 2026-04-25 | webui | required out of Advanced + phase-aware Autonomy + refetch survival | b77288fa139f |
| 2026-04-25 | webui | explicit enable-checkbox per Advanced parameter | 54ee511b151d |
| 2026-04-25 | webui | phase.supports_autonomy schema field + boolean+required reject | bd3c63efc407 |
| 2026-04-25 | webui | live CLI parameters in CommandPreviewPanel | 717ebc32e988 |
| 2026-04-25 | webui | NewIssueModal Advanced parameters section | c36df033a387 |
| 2026-04-25 | webui | server-side CLI parameters resolution + validation | 941c77c571a5 |
| 2026-04-24 | webui,project | cross-repo contract versioning for run-config + actions + profiles | 13ac5b676c8b |
| 2026-04-23 | webui | task-list-unified — VS Code-style task list for TodoWrite + TaskCreate + TaskUpdate | 958a4892b788 |
| 2026-04-23 | webui | port-env-support — PORT/VITE_PORT for parallel dev-server stacks | e49b8242112d |
| 2026-04-23 | webui | chat-rendering-polish — align BubbleTranscript with bubble-states.html mockup (6 ACs) | 8022e42f6f1c |
| 2026-04-23 | webui | adopt-phase — expose /shipwright-adopt via New Task dropdown | 5d13d3e8e158 |
| 2026-04-22 | webui | iterate 3 — design overhaul, project-task wiring, configurable actions, 3-pane TaskDetail | ebf826e514b7 |
| 2026-04-20 | webui | iterate 2.3 — TaskBoard + Inbox UX + coverage gaps | d3e06318027b |
| 2026-04-19 | webui | iterate 2.2b — bubble layout + virtualization + auto-scroll | 0188b3e28917 |
| 2026-04-19 | webui | iterate 2.2a — markdown rendering + parser hardening | 08576e49b14f |
| 2026-04-19 | webui | iterate 2.1 — launch-command --name flag + title rename | b14d1bf363a0 |
| 2026-04-19 | webui | external-launch pivot (Plan D'' variant a, Sub-iterates 0-2) | 77d3e7ae1d3f |
| 2026-04-18 | webui/chat | sub-iterate B — AUQ as first-class tool UI + stall instrumentation | cb65db532c8a |
| 2026-04-18 | webui/chat-rendering | sub-iterate 0 — contract foundation | d1010ea6b703 |
| 2026-04-17 | iterate14.12 | mid-task model switching + settings.defaultMode wins over localStorage | c3afe13afe5b |
| 2026-04-16 | iterate14.11 | task detail header pause indicator + resume button | df6c1bdf20cd |
| 2026-04-16 | iterate14.9 | bug fixes + opus 7 + auto mode | 0402068484d6 |
| 2026-04-16 | iterate14.8.3 | chat composer stop + modelselector redesign + rest hydration | 365b5adedb98 |
| 2026-04-16 | iterate14.8.2 | settings defaults + project color + deep-link | da4161cc4a73 |
| 2026-04-15 | iterate14.7.2 | multi-project kanban with colored strips + filter chip | 011484be766c |
| 2026-04-15 | iterate14.7.1 | P1 UX polish bundle — model selector sync + paste buttons + inbox nav + mode badge + constitution rule | a3d1596882ac |
| 2026-04-15 | iterate14.6 | playwright e2e suite + dynamic model label | e10d4325a55a |
| 2026-04-15 | iterate14.5 | red flag banner for non-blocked AskUserQuestion | 7a5754b3596b |
| 2026-04-15 | iterate14.4 | create menu + pipeline modal + linear-style shortcuts | 23643a7b275f |
| 2026-04-15 | iterate14.2 | multi-question inbox with parts[] schema | 626f70ca989a |
| 2026-04-15 | iterate14.1 | preview button + profile-loader + run plugin profile field | a880885daf99 |
| 2026-04-15 | iterate14.0 | phase dropdown cleanup + iterate auto-detection | faa0d746e307 |
| 2026-04-14 | webui,iterate13 | flip to unified render, delete band-aids, remove env flag | 94e12bd8e243 |
| 2026-04-14 | webui,iterate13 | expand useSSE with chat:message ChatMessage handler | c499d5592636 |
| 2026-04-14 | webui,iterate13 | add Zustand turnStatusStore + useTurnStatus selector | fb54e5ba38c9 |
| 2026-04-14 | webui,iterate13 | add mergeCommitted pure helper with id dedupe and timestamp sort | 5d50f50be6d9 |
| 2026-04-14 | webui,iterate13 | Phase 0 — broadcast extracted ChatMessages over SSE | c4ac3a87b1ec |
| 2026-04-13 | webui | probe claude CLI and show missing-CLI banner | 94b6d0c4f4a4 |
| 2026-04-13 | hooks | content-aware CLAUDE.md drift detection | 72b8f2b5d169 |
| 2026-04-13 | webui | mid-task permission mode switching + autonomy sync to run_config | e0a8f6462938 |
| 2026-04-13 | webui | phase detection for task creation | e958905959cd |
| 2026-04-12 | webui | port companion markdown + left-align user msg + image upload | 49310336c4a9 |
| 2026-04-12 | webui | chat rendering — persist all NDJSON types, real-time streaming, tool/thinking components | da6e6eb3dec4 |
| 2026-04-12 | webui | edit task modal, show description popover, guide install docs | 4b9a44b54d6d |
| 2026-04-11 | client | add intent detection hint in chat input | 354a5f1070e8 |
| 2026-04-11 | client | implement Projects, Inbox, and Settings pages | 843adec3ab05 |
| 2026-04-11 | client | add card enrichment with classify and start task actions | c83bb4d56d50 |
| 2026-04-11 | client | implement 4-step project wizard with stack profiles | 5a1bba6755fd |
| 2026-04-11 | client | implement file explorer with directory tree and git status | 95c91779fc01 |
| 2026-04-11 | client | implement all viewer renderers — code, HTML, JSON, overlays | caef714db97e |
| 2026-04-11 | client | implement Smart Viewer with tab management and Markdown renderer | c1a0b6a346ff |
| 2026-04-11 | client | implement phase-to-status mapping with per-project overrides | 17064c756794 |
| 2026-04-11 | client | implement chat engine with messages, tools, and input toolbar | 22040c547ef0 |
| 2026-04-11 | client | implement Task Detail page with resizable two-panel layout | 725bb3dab6e7 |
| 2026-04-11 | client | add filter bar, view toggle, and sortable list view | 6b09068d87c4 |
| 2026-04-11 | client | add New Issue modal with background auto-classification | 7cbfdb670e20 |
| 2026-04-11 | client | implement Kanban board with columns, cards, and project tabs | 7418d5f44b69 |
| 2026-04-11 | client | add TanStack Query hooks, SSE integration, and API layer | 842f0bdf72aa |
| 2026-04-11 | client | add app shell with sidebar navigation and routing | 8ffe1cd20748 |
| 2026-04-11 | api | implement all REST API routes and wire up server entry point | e086fd7db7c8 |
| 2026-04-11 | sse | implement SSE manager with broadcast and route handler | 72702a2ba8e6 |
| 2026-04-11 | inbox | implement inbox manager and chat store | 6c34f784a1bd |
| 2026-04-11 | registry | implement project manager, config reader, and file watcher | a55043308ce9 |
| 2026-04-11 | governor | implement process governor with concurrency semaphore and heartbeat | f06953d27803 |
| 2026-04-11 | adapter | implement Claude CLI adapter with NDJSON stream parser | be8f553a8175 |
| 2026-04-11 | tasks | implement task manager with Kanban status derivation | bed5199fac60 |
| 2026-04-11 | events | implement event reader, writer, and in-memory event store | 871b60833db5 |
| 2026-04-11 | types | add shared TypeScript type definitions | 111b1ee75c90 |
| 2026-04-10 | server | scaffold Hono server with health endpoint, CORS, and error handling | b002cd6e5a40 |

### Chores (chore) — 172 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-11-18 | release | v0.34.1 (#614) | 50b61397a034 |
| 2026-11-15 | compliance | reconcile B7 and H1 audit findings (#607) | ce715dba297b |
| 2026-11-14 | events | switch to the per-run drops event layout (#606) | 591ed6ddb899 |
| 2026-11-08 | codex-watcher | keep codex-task-watcher.ts at 300 lines (#585) | 49f95290369c |
| 2026-11-07 | release | v0.31.0 (#582) | bf4016d26eb5 |
| 2026-11-05 | release | v0.30.0 (#580) | 498a67484cfe |
| 2026-11-05 | deps | sync lockfile versions to 0.29.1 (#577) | d9879c05e53c |
| 2026-11-04 | release | v0.29.1 (#576) | eb3212116adc |
| 2026-11-04 | compliance | reconcile B7, G2, H1 and I5 audit findings (#570) | 7f30c2a1d01d |
| 2026-10-26 | compliance | reconcile G2 and H1 audit findings (#537) | 297b4a635d43 |
| 2026-10-24 | compliance | reconcile B7, D1, D-layer and H1 audit findings (#533) | 89f4e86f48e1 |
| 2026-10-17 | events | record the v0.28.0 changelog phase_completed event (#531) | 6a38d249f3dd |
| 2026-10-17 | ci | Bump actions/setup-node from 6 to 7 (#527) | 4de69d3af209 |
| 2026-10-17 | ci | Bump actions/upload-artifact from 6 to 7 (#526) | c6e4a36378b1 |
| 2026-10-09 | compliance | allow the "pr-review" commit scope in G2 (#520) | 893c9c793c77 |
| 2026-10-09 | ci | Bump peter-evans/create-or-update-comment from 4.0.0 to 5.0.0 (#514) | b8ddfaaaa762 |
| 2026-10-09 | ci | Bump actions/checkout from 4 to 7 (#513) | 4454f4b6c7f8 |
| 2026-10-08 | ci | Bump actions/upload-artifact from 4 to 6 (#510) | 61710e13de08 |
| 2026-10-08 | ci | Bump actions/setup-node from 4 to 6 (#509) | e7bc67703448 |
| 2026-10-08 | ci | Bump actions/setup-python from 5 to 7 (#508) | ca6711cb047b |
| 2026-10-08 | ci | Bump actions/github-script from 7 to 9 (#507) | 1438f3195907 |
| 2026-10-08 | ci | enable Dependabot for GitHub Actions only (#506) | 8eddc8560269 |
| 2026-09-29 | compliance | allow the "config" commit scope in G2 (#498) | 15cb645d497e |
| 2026-09-29 | config | declare "Prepare review request" an advisory check (#496) | da143d0f7de7 |
| 2026-09-29 | compliance | reconcile B7, F5, F6, H1 and retag D-orphan tests (#494) | 9edc48409396 |
| 2026-09-28 | webui | dismiss stale codex-model-catalog-dropdown triage card (#491) | a8c8b1a633e9 |
| 2026-09-28 | webui | close 3 phase-quality Tier-1 gates (design C1/D1, iterate W3) (#489) | cb0e2375af8e |
| 2026-09-26 | webui | pre-bump session-parser.ts bloat-baseline ceiling to 842 (#484) | be02273f9e5f |
| 2026-09-08 | ci | bump pinned shipwright-compliance checkout for manifest schema v4 | 2c4ba5c0088d |
| 2026-09-03 | external-review | route the GPT review leg through Codex CLI (#414) | 4f80757ff9e9 |
| 2026-09-01 | release | v0.26.0 (#406) | c064c89ec0d3 |
| 2026-08-29 | docs | sync guide.md with the npx bootstrapper, Mission tab, Intent Wizard doors (#396) | f4dae7bb194d |
| 2026-08-27 | release | v0.25.0 (#394) | bbcc9d618705 |
| 2026-08-08 | gitignore | track shipwright_model_config.json via root-anchored allowlist (#352) | 8802b00328c2 |
| 2026-07-30 | adr | regenerate INDEX.md so it lists ADR-134 through ADR-138 (#334) | b0d9657365e0 |
| 2026-07-30 | repo | keep Spec/ fully local, commit the iterate planning residue (#333) | e7922fecf7cd |
| 2026-07-27 | triage | port the two-stage PR review from shipwright#437 | 6941dbe90f7a |
| 2026-07-21 | compliance | fix the iterate ledger shape + trim the agent-doc entries to budget (#308) | a20ec59d14c2 |
| 2026-07-21 | traceability | regenerate manifest + RTM to campaign schema 3, recognise it in the reader (FR-01.66) (#304) | f392abf0a241 |
| 2026-07-19 | agent-docs | backfill missing iterate records for the mission-artifacts campaign (#298) | 5f620db3ca72 |
| 2026-07-18 | ci | unpin GitHub-owned actions, drop the hosted updater (reverts #285) (#290) | a0785e45bbca |
| 2026-07-17 | ci | pin GitHub Actions to commit SHAs + weekly Dependabot (#285) | 789dbec26130 |
| 2026-07-12 | release | v0.23.0 (#247) | ac845a1eb7cf |
| 2026-07-08 | ci | flip the diff-coverage gate to hard-block + SHA-pin the composite action (#215) | b0e24d11d325 |
| 2026-07-08 | release | v0.22.0 (#212) | 69d7e83ff89b |
| 2026-07-07 | triage | dismiss gh-security:webui false alarm (accepted-risk GH-owned action-tags) (#209) | 6f9abf5cfc51 |
| 2026-07-07 | triage | opt into accepted-risk GH-owned action-tag tailoring (#208) | 6e77a3ef66d4 |
| 2026-07-01 | compliance | re-grade with the composition-neutral Control Grade (B to A) (#193) | 738c35ea029a |
| 2026-06-30 | ci | remove native OpenSSF Scorecard workflow (wrong anchor for AI-first) (#190) | ae24cf9ca887 |
| 2026-06-30 | compliance | regenerate traceability-matrix with the UTC-date renderer (#188) | e4590f6d908a |
| 2026-06-30 | compliance | regenerate test-evidence + traceability with the navigable renderer (#187) | 83f42db12434 |
| 2026-06-28 | compliance | light the Security dimension (0 high/critical) -> A99 (#181) | 056251a475fe |
| 2026-06-28 | compliance | regenerate dashboard + reconcile → honest A (B89→A98) (#179) | 0da7a87ede74 |
| 2026-06-28 | compliance | backfill requirement traceability — classify all events + close NOT-VERIFIED FRs (BP-1 WebUI) (#178) | 38b18977e1f6 |
| 2026-06-27 | terminal | split version-pin assertions into xtermAddons.pins.test.ts (#176) | c1cdc56a6c26 |
| 2026-06-22 | release | v0.21.0 (#166) | 0a23bdbdef84 |
| 2026-06-17 | release | v0.20.0 (#156) | 4a5ed5eaf6e6 |
| 2026-06-17 | launch-prep | Beta branding, issue templates, and server typecheck script (#155) | 5fb7c70b226a |
| 2026-06-17 | launch-prep | scrub residual PII and tighten repo hygiene (#154) | 4959bac67740 |
| 2026-06-15 | release | v0.19.0 | 6249e85ac34d |
| 2026-06-14 | compliance | tighten bloat baseline ceiling for terminal/routes.ts (620->509) (#138) | cf58ce85dd6e |
| 2026-06-11 | release | v0.18.0 | 1d13757f801f |
| 2026-06-11 | triage | sweep 3 outbox append(s) into branch | e60d9af06f3f |
| 2026-06-11 | gitignore | keep campaign planning dirs local-only | 98ca01b5b682 |
| 2026-06-10 | triage | fold 2 main-tree background append(s) | d36dfa8ae26a |
| 2026-06-10 | — | scaffold canonical .shipwright/ artifact-ignore block into .gitignore | 6274a9f27282 |
| 2026-06-09 | triage | sweep 1 outbox append(s) into branch | 4521ac382316 |
| 2026-06-09 | — | scaffold canonical .shipwright/ artifact-ignore block into .gitignore | 9fb48425cade |
| 2026-06-09 | triage | fold 6 main-tree background triage event(s) (post-rebase) | 1083ee418840 |
| 2026-06-08 | triage | fold 8 main-tree background append(s) | 0408080071a8 |
| 2026-06-09 | — | scaffold canonical .shipwright/ artifact-ignore block into .gitignore | 9722556cdfd7 |
| 2026-06-08 | — | scaffold canonical .shipwright/ artifact-ignore block into .gitignore | 221a72122e3f |
| 2026-06-08 | — | scaffold append-log union merge driver into .gitattributes (#115) | bbb4127822b7 |
| 2026-06-08 | triage | fold 7 main-tree background append(s) | be7af387a8e9 |
| 2026-06-07 | triage | track .shipwright/triage.jsonl as git SSoT + GC machine-churn | 5aaaff1d0570 |
| 2026-06-05 | compliance | backfill event-log for 10 event-less commits — close B7 (sub-iterate A) | 9132981b477c |
| 2026-06-04 | security | allowlist sidekiq-secret false positive (cafebabe:deadbeef) | 723000c855d7 |
| 2026-06-03 | campaign | mark 2026-05-25-bloat-cleanup-C-webui complete (8/8) | a252117061cd |
| 2026-06-02 | iterate | point iterate-entry adr at the run-id decision-drop | f7ced2fec284 |
| 2026-06-02 | iterate | point iterate-entry adr at the run-id decision-drop | 7b721202db78 |
| 2026-06-02 | iterate | finalization artifacts for terminal-idle-attachment-gate | 7832ab3feb40 |
| 2026-05-31 | release | v0.17.0 ADR-aggregation sidecars + dashboards | bbca6275a5e9 |
| 2026-05-31 | release | v0.17.0 | dfdb05631bdc |
| 2026-05-31 | iterate | attach spec-commit SHA to work_completed event (F6.5) | de1e7be0a2e5 |
| 2026-05-31 | iterate | refresh session_handoff (finalization complete) | 6a6c1fe34d41 |
| 2026-05-31 | iterate | canonical changelog drop filename (_001.md) | e1486a067947 |
| 2026-05-31 | iterate | rename test_completeness.summary -> counts for verifier | b7c82de131e2 |
| 2026-05-31 | iterate | finalization artifacts for reopen-done-task | 7d7f122d6fa8 |
| 2026-05-31 | iterate | record work_completed event for reopen-done-task | 0a820608a01a |
| 2026-05-29 | gitignore | ignore .shipwright/agent_docs/runtime/ (ADR-089 runtime/snapshot split) | 8effb7799437 |
| 2026-05-29 | events | backfill orphaned work_completed event for transcript-renderer-scroll | 5615d631d0c9 |
| 2026-05-27 | events | record evt-18779597 for iterate-2026-05-27-fix-phase-pill-iterate-title-fallback | 14bcfc792c79 |
| 2026-05-27 | triage | dismiss trg-c00254ab — routes.ts 620 LOC ist kein Bloat | 7ee5c6364451 |
| 2026-05-27 | bloat | ratchet TaskCard.tsx baseline.current down 609 -> 606 | faf3e529abd6 |
| 2026-05-27 | iterate | set adr field to run_id for F11 verifier | 4bf80e13fa72 |
| 2026-05-27 | triage | add trg-c00254ab follow-up for ADR-103 retirement remainder | 45ba92cf1255 |
| 2026-05-27 | — | dismiss trg-880260fc + backfill event log + dashboard regen | 7597d07bca9e |
| 2026-05-26 | events | record evt-490d6b9f for iterate-2026-05-26-public-launch-hardening-webui | c8278ca498b7 |
| 2026-05-26 | events | record evt-348e51b8 for iterate-2026-05-26-campaign-C-C4-new-issue-modal-split | 68fefba24fe2 |
| 2026-05-27 | test-results | correct unit test count after final regression re-run | bc7a1bae9523 |
| 2026-05-25 | events | record C8 work_completed event (evt-956e1c71) | c0e0b005dada |
| 2026-05-25 | bloat | accept pty-manager.ts as deep module, file ADR-101 | 294778c56b39 |
| 2026-05-25 | events | record C1 work_completed event (evt-425538a1) | cbd6f7c46363 |
| 2026-05-25 | campaign-c | C1 verify CLAUDE.md is already below bloat threshold | 8259fa2031d0 |
| 2026-05-25 | campaign | seed Campaign C — WebUI bloat cleanup scaffolding | 19c1eec185ff |
| 2026-05-25 | compliance | regen change-history + traceability post-rebase onto #60 | 73b2c8ef598e |
| 2026-05-23 | compliance | regen change-history + traceability post-rebase onto #58 | ed8524e6e92e |
| 2026-05-23 | events | record evt-994b3a6e for iterate-2026-05-23-reconcile-b7-missing-events | 1c284e2a9482 |
| 2026-05-23 | release | v0.16.0 | 3055778ccac1 |
| 2026-05-22 | release | v0.15.0 | 734142e0ff65 |
| 2026-05-22 | compliance | regen bookkeeping after rebase onto #51+#54 | f08b66a6ae36 |
| 2026-05-22 | compliance | regen change-history after PR #54 landed on main | a4ee4d779db0 |
| 2026-05-22 | compliance | regen post-rebase to include PR #52 in change-history | f31dc9b465b8 |
| 2026-05-20 | events | fix two malformed dashboard rows | d33547d565af |
| 2026-05-20 | compliance | auto-regenerated artefacts include Phase 0a backfill | ead2eb5cf495 |
| 2026-05-20 | events | backfill change_type for 4 non-FR iterates (Phase 0a) | 24547e774bda |
| 2026-05-20 | events | backfill affected_frs for 18 prior iterates (Phase 0a) | fa1934fed828 |
| 2026-05-20 | compliance | auto-regenerated artefacts include launch-prep commits | 0644173a48e7 |
| 2026-05-20 | compliance | refresh commit SHAs after history rewrite | 265f92300ef9 |
| 2026-05-20 | launch-prep | drop stale skill-compliance docs, fix doc path refs | cad4ac958640 |
| 2026-05-20 | launch-prep | scrub local paths, Tailscale host and IP | b4767626bba5 |
| 2026-05-20 | launch-prep | publish .shipwright/ SDLC documentation | 2265e397dfbf |
| 2026-05-20 | release | v0.14.0 | 087c18a8121c |
| 2026-05-19 | tooling | adopt oxlint and env-isolate the CORS test | 100e05f009f0 |
| 2026-05-18 | release | v0.13.0 | 217f1b6f0d73 |
| 2026-05-17 | — | remove orphaned /shipwright-adopt e2e baseline | dc074fdcedd6 |
| 2026-05-17 | release | v0.12.0 | 7f874381c693 |
| 2026-05-16 | scripts | add production server start/stop scripts; align install-windows env-loading | c64548c7f73b |
| 2026-05-16 | release | v0.11.1 | e6adb312ca5e |
| 2026-05-15 | release | v0.11.0 | c379d3494ce2 |
| 2026-05-15 | compliance | add audit_config.json + gitignore generated audit report | 97d59ac45069 |
| 2026-05-14 | terminal | add ?atlasMaintenance=off kill switch + A/B regression probes (ADR-099) | d496a511e144 |
| 2026-05-11 | security | sync security.yml from monorepo (codeql v4 + continue-on-error) | ea98b0f98073 |
| 2026-05-11 | workflows | drop dormant security + claude-review workflows from monorepo templates | c2becc673048 |
| 2026-05-10 | release | v0.9.0 | 25ffcb20182b |
| 2026-05-08 | iterate | v0.8.8 finalization — CHANGELOG drops + ADR-078 (locally) | 69f637c7b67e |
| 2026-05-08 | iterate | v0.8.7 finalization — CHANGELOG drops + ADR-077 (locally) | 78fcba4b356e |
| 2026-05-08 | iterate | v0.8.6 AC-2 follow-up finalization — drop file + ADR-076a amendment (locally) | a37e222cba2d |
| 2026-05-07 | iterate | v0.8.6 finalization — CHANGELOG drops + ADR-076 (locally) | e81d1ed585e9 |
| 2026-05-07 | iterate | v0.8.5 finalization — CHANGELOG drops + ADR-075 (locally) | 2ab348cf2874 |
| 2026-05-07 | iterate | v0.8.4 finalization — CHANGELOG drop + ADR-074 (locally) | e7f5a8e5608f |
| 2026-05-07 | iterate | v0.8.3 finalization — CHANGELOG drops + ADR-073 (locally) | 2361ad8a20d9 |
| 2026-05-06 | claude | drop suggest_iterate UserPromptSubmit hook | 27ffbcf81a05 |
| 2026-05-06 | release | v0.8.1 | d137d7af2b31 |
| 2026-05-05 | release | v0.8.0 | 2ab779049252 |
| 2026-05-05 | iterate | finalization artifacts for iterate-20260504-embedded-terminal-auto-launch-disk | ad391d5b1bb8 |
| 2026-05-04 | iterate | Fixed-category changelog drop for ADR-067 phase 6.2 fixes | b0a9ed120e3a |
| 2026-05-04 | iterate | Fixed-category changelog drop for ADR-067 phase 6.1 fixes | 29f49fb525da |
| 2026-05-03 | iterate | Fixed-category changelog drop for ADR-067 phase 6 fixes | 13eae28ec94c |
| 2026-05-03 | iterate | finalization artifacts for iterate-2026-05-03-embedded-terminal-launcher | b3c4aa202b33 |
| 2026-05-03 | release | v0.7.0 | 5e8bb60dc3fc |
| 2026-04-30 | adopt-cleanup | remove obsolete root dirs + harden .gitignore | 19cfc476d95b |
| 2026-04-30 | shipwright | adopt repository into Shipwright SDLC | b2529a077e37 |
| 2026-04-27 | release | v0.6.0 | eb0ea340a30b |
| 2026-04-26 | release | v0.5.0 | 9141e6edd6df |
| 2026-04-26 | release | v0.4.2 | ffc9c35741ab |
| 2026-04-26 | release | v0.4.1 | 9caa61709235 |
| 2026-04-25 | release | v0.4.0 | 45ebcbfe1e08 |
| 2026-04-25 | release | v0.3.2 | 3c31923a58b7 |
| 2026-04-25 | release | v0.3.1 | 39dc2831d04e |
| 2026-04-25 | release | v0.3.0 | 31cad2f698d6 |
| 2026-04-25 | release | v0.2.1 | 44a14235e811 |
| 2026-04-25 | release | v0.2.0 | 431039004302 |
| 2026-04-24 | — | post-extraction setup — README, LICENSE, Makefile, CI, path rewrites | 44cd07e1821a |
| 2026-04-19 | webui | server sweep + docs (Plan D'' Sub-iterate 3) | 963d52f9916e |
| 2026-04-18 | webui/chat | re-remove deprecated components accidentally restored in 1d571b4 | 5b7a8688d0da |
| 2026-04-13 | webui | untrack shipwright_test_results.json | f572db768363 |
| 2026-04-13 | webui | block pipeline artifacts and untrack e2e-results | f0410f1d1e2b |
| 2026-04-13 | — | bump shipwright-run lock to 0.2.0, tweak TaskHeader spacing | 8a8ac3f9d157 |
| 2026-04-12 | webui | retroactive iterate backfill for v0.1 triage (3 themes) | 45a709dae189 |
| 2026-04-11 | test | add missing test prerequisites and design artifacts | eb43882cf8e8 |
| 2026-04-11 | client | scaffold Vite 6 + React 19 project with TailwindCSS 4 | 5e114b881034 |

### Documentation (docs) — 90 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-11-30 | campaign | carry B1's review follow-ups into the B2 unit brief (#650) | 91f9dbc61a0c |
| 2026-11-30 | campaign | sync the assistant-sessions units file with the live B1 spec (#648) | 1bb094718ff0 |
| 2026-11-30 | spike | assistant-sessions spike findings (server PTY, menu keys, guard, env, CLI cold start) (#642) | 555ab307ba8a |
| 2026-11-30 | campaign | apply the spike verdicts to the assistant-sessions plan (#643) | f6ebf390f6aa |
| 2026-11-29 | lead-sessions | W0 mockups (#639) | 873e5e4d089f |
| 2026-11-29 | campaign | define the assistant-sessions campaign (webui) (#640) | 1416114ffd60 |
| 2026-11-27 | — | describe Shipwright as an AI software factory that you control (#634) | 23fe19078bf8 |
| 2026-11-23 | planning | campaign brief for reviewing lead proposals in the WebUI (#623) | f17e0eae73a7 |
| 2026-11-22 | reminders | redo W0 mockups in the real app branding (#617) | 72d39c6dcc04 |
| 2026-11-22 | reminders | static HTML mockups for the reminders WebUI (W0) (#616) | 9f7f9199a8d2 |
| 2026-11-22 | campaign | brief for reminders part 2 (reminders-webui), mockups first (#615) | 9f64921c073d |
| 2026-10-31 | — | slim CLAUDE.md DO-NOT guards 25-33 to one-liners, move rationale to regression_guards.md (#550) | 6fb257c2b07b |
| 2026-10-10 | — | correct prerequisites (Python 3.11+ with uv for the full npx flow) (#525) | df41250af9c4 |
| 2026-10-07 | — | refresh Command Center board and task screenshots (#502) | 841d82cf20b2 |
| 2026-09-26 | webui | re-sync AGENTS.md with monorepo Codex operating contract (#487) | dbc153107c7b |
| 2026-09-10 | — | document --plugins-only and --webui-only flags in README + guide (#460) | 80b827cd0a6f |
| 2026-09-01 | terminal | document root cause of residual table-only smear (ADR-288) (#405) | fa86f26bd1b9 |
| 2026-08-30 | readme | fix broken triage-inbox link to guide.md §4.11 (#398) | 11e5a612fb43 |
| 2026-08-08 | — | track Codex operating policy (#353) | 0db83535f1cd |
| 2026-07-31 | claude-md | carry the review-subagent standing request into webui (#337) | ef57da35f10e |
| 2026-07-22 | inbox | record the answer-in-place spike and the decision not to build it (#315) | b84d6b4fd87e |
| 2026-07-21 | mission | state the upstream cross-repo contracts where the code is edited (#306) | 6aa8f6a354f5 |
| 2026-07-18 | agent-docs | canonical run_id changelog anchor + shape/budget gate (#288) | 152152da73bb |
| 2026-07-17 | spec | restructure adopted FR spec into 14 capability areas with plain-language descriptions (#287) | d800dfbb3a6d |
| 2026-07-10 | claude-md | condense DO-NOT guards + architecture rules to one-line index (#222) | 5e4f9580e3ab |
| 2026-07-09 | claude-md | guide plain-language phrasing for questions to the user | 3bc474110b69 |
| 2026-07-06 | conventions | record create-dialog "More options" collapse convention (#199) | 79b475a5b7ef |
| 2026-06-24 | images | update command-center board screenshot (#173) | d9be7e7f8eb1 |
| 2026-06-24 | — | drop "or VS Code" from the parallel-projects tagline | 3f266f7469dc |
| 2026-06-21 | guide | replace prose em-dashes with colons, periods, and commas | 14751220a2ce |
| 2026-06-21 | readme | replace em-dashes with colons, periods, and commas | 0142d6bcb235 |
| 2026-06-21 | — | surface the embedded terminal in the guide feature list; trim em-dashes | 27a3943ba062 |
| 2026-06-21 | — | lead README and guide with the shared "keep context true" USP | e66e191a6945 |
| 2026-06-19 | — | drop "run it in your own terminal" as a second path (#162) | 6c8a35875e79 |
| 2026-06-18 | readme | mirror monorepo branding, add screenshots, drop internal refs (#161) | 3f8f8cadc805 |
| 2026-06-14 | agent-docs | compact over-budget entries + de-blank-line Updates sections (#144) | 09baf5c95782 |
| 2026-06-14 | guide | document ~/.claude.json self-heal in production restart (#137) | e93f7ca5634a |
| 2026-06-13 | guide | audit guide.md vs code/ADRs/RTM + align package.json version (#133) | da82487797e7 |
| 2026-06-13 | readme | production-first install + guide/Makefile correctness fixes (#132) | 266abf43717e |
| 2026-06-12 | agent-docs | condense architecture.md + conventions.md to ADR-anchored pointers (#128) | 870ff5a79963 |
| 2026-06-09 | spec | record FR-01.33 live per-step in_progress MODIFY criterion | 6ed8d6ff2f4f |
| 2026-06-08 | spec | record FR-01.30 outbox-union MODIFY acceptance criteria | 5544c0bfb5d9 |
| 2026-06-08 | arch | document post-replay full-viewport refresh fix | a7a0257e4413 |
| 2026-06-07 | changelog | A5.6 Phase B false-positive fix drop | a9c91033b89f |
| 2026-06-07 | compliance | reconcile A5.6 (accept deliberate Phase B) + F5 arch-drops + G2 scope | 97cf06551448 |
| 2026-06-07 | architecture | document iterate-2026-06-07-fix-touch-scroll-pty-keystrokes | 632d8de7e855 |
| 2026-06-02 | ci | correct stale upload-sarif @v3 comment to @v4 | e3dd81cda08f |
| 2026-05-31 | spec | add FR-01.01 re-open acceptance criterion (F1 spec impact) | 525937258bc7 |
| 2026-05-30 | spec | append FR-01.02 acceptance criterion for smartviewer-render-ux | a3606bb81986 |
| 2026-05-30 | spec | append FR-01.02 acceptance criterion for pr-card-status | 5df6b741223d |
| 2026-05-29 | agent-docs | resync architecture/conventions/component-inventory to current state | 8e0447887a0e |
| 2026-05-27 | guide | refresh §6.4 / §6.8 / §10 with v0.14-v0.16 user-facing changes | 15b328f40c94 |
| 2026-05-27 | adr-103 | backfill commit hash for retirement candidate #1 | 66d5024d0bbe |
| 2026-05-27 | adr | ADR-103 bloat-exception for terminal/routes.ts | 670761d52673 |
| 2026-05-26 | governance | public-launch hardening — Superpowers anti-slop PR template + Acknowledgments (P1.1, webui leg) | 1c31e581bb32 |
| 2026-05-23 | spec | append FR-01.28 acceptance criteria for terminal-selection-uxd | dd4ef97e4285 |
| 2026-05-21 | spec | update FR-01.30 ACs for Fix-now NewIssueModal rewire | 16af884f042d |
| 2026-05-21 | test-status | record Phase 0d FAIL-row dismissals (webui) (#50) | e37be72893e6 |
| 2026-05-21 | claude-md | strip Iterate annotations + slim DO-NOT guards (Phase 0e) (#49) | afa2287f9e6d |
| 2026-05-21 | adr | slim down ADR-087/088 + extract details to planning/adr spec files (Phase 0c) (#47) | f8122d4ae238 |
| 2026-05-20 | adr | add Part I + Part II banners to decision_log | 62b7fc9e957b |
| 2026-05-20 | governance | add CODE_OF_CONDUCT, CONTRIBUTING, SECURITY policy | ab6e0998f1be |
| 2026-05-19 | changelog | record the triage-promote launch-chain fix | 9855e3e21183 |
| 2026-05-16 | — | note triage/ component dir in CLAUDE.md structure tree | 218cd4c7f7e9 |
| 2026-05-16 | — | align README + guide with embedded-terminal flow and Triage tab | aa22038cc6a0 |
| 2026-05-15 | readme | add Triage tab section (FR-01.30, ADR-101) | 34e903254670 |
| 2026-05-14 | changelog | add two unreleased drops for CLAUDE.md alignment + Structure drift fix | 2c2d7dbb8418 |
| 2026-05-14 | claude-md | align WHAT/Architecture rules to embedded-terminal auto-execute + close Structure drift | b2d484a2a2c2 |
| 2026-05-14 | client | drop stale "nothing copies" from Save-to-Backlog tooltip | 5c5b3d893eef |
| 2026-05-14 | guide | align launch flow to embedded-terminal auto-execute | a24652e8a993 |
| 2026-05-12 | server,test | sweep stale disk-first comment + tighten cursor axis assertion (E code-review follow-up) | 0052184908a7 |
| 2026-05-12 | terminal | sweep stale chunked-replay references post-ADR-087 (campaign code-review follow-up) | 29bf0ade61e3 |
| 2026-05-10 | guide | document SHIPWRIGHT_NETWORK_PROFILE + .env.local workflow | e3857d7cdc08 |
| 2026-05-08 | server,test | v0.8.7 — second-pass review fixes (timing safety doc + chunk-split test) | aa3d27f817a8 |
| 2026-05-07 | terminal | v0.8.3 Stage 0 — disclosure footer mentions Claude image-cache path | 8a13a67d69d5 |
| 2026-05-07 | guide | add PowerShell + cmd.exe syntax for VITE_HOST | d356bbe828fa |
| 2026-05-04 | iterate | Phase 0 — ADR-068-A1 spec + DO-NOT regression guards (auto-launch + disk persistence) | 278370000ec5 |
| 2026-05-01 | webui | document actions.json upload UI + Projects-row navigation | ab5cffa3ee66 |
| 2026-04-27 | webui | trim §6.7 framework concept to a one-sentence pointer | f5c0f3f1be1d |
| 2026-04-27 | webui | document multi-session pipelines + Continue Pipeline UX in guide.md | 9cf7489ecfe6 |
| 2026-04-26 | webui | drop confusing VS Code row from §3 recommended setup | d4a7863df72d |
| 2026-04-26 | webui | rewrite guide.md for VS Code + Claude Extension users | 9e1e8d20fb65 |
| 2026-04-26 | webui | strict how-not-why rewrite of guide.md | 5fe6cd9257fe |
| 2026-04-26 | webui | drop historical version references in guide.md | 7298bf5f97a1 |
| 2026-04-26 | webui | add docs/guide.md as source of truth | 24e82b8a19e4 |
| 2026-04-24 | webui, guide | honest parallel-worktree language + cache-drift pitfall | 690a99a792fd |
| 2026-04-24 | webui | ADR-058 — three-fix bundle (status, padding, system pills) | 6a37493f82ee |
| 2026-04-20 | webui | iterate 2.4 — sync CLAUDE.md + ADR-035 | 84a04d9b3ba4 |
| 2026-04-13 | — | refresh README, guide, CLAUDE.md for Early Access first impression | fd9efff02ce4 |
| 2026-04-11 | — | track agent_docs, planning, designs, and configs in git | 07b04211b083 |

### Tests (test) — 37 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-12-02 | server | make the uv resolver tests independent of a real uv on the machine (#661) | 245de02143e1 |
| 2026-11-24 | — | CRLF-safe W1 fixtures and a home guard for Org/Lead e2e specs (#628) | d6828ba73dee |
| 2026-11-13 | triage | split TriageItemRow tests under the 300-line cap; tighten bloat baseline (#600) | 4832243c263b |
| 2026-10-09 | e2e | repair the 25 stale specs - full isolated suite green (#518) | 5e852211f1fa |
| 2026-10-09 | e2e | specs 55/80/80b seed and clean up their own fixtures (#517) | f683c8b688be |
| 2026-10-09 | client | disambiguate useSplitterKeydown test names (tag-binding gate) (#516) | bb3a3c8e444f |
| 2026-10-07 | — | backfill @covers FR-01.38 tags on PR #465 mobile triage tests (#503) | c211320c44f2 |
| 2026-07-30 | terminal | gate the drop-resync spec in CI and make its waits assertion-based (#336) | bedbb55f47db |
| 2026-07-29 | mermaid | render real diagrams in a real browser so a dependency bump cannot pass green (#331) | fa475c1e6ae9 |
| 2026-07-18 | traceability | webUI retrofit — @covers tags, manifest, RTM, D-orphan (reconciled to #287) (#289) | d19b6b9081fb |
| 2026-07-15 | e2e | stop v0-9-5 replay-snapshot specs flaky-failing on Windows (harness half of #254) (#256) | daf1e386f8e8 |
| 2026-07-15 | e2e | harness hardening — isolated suite, CI gate, visual regression, terminal byte-path guard (A00) (#252) | ed624369543a |
| 2026-07-11 | e2e | repair the two ADR-038 schema E2E guards on an isolated store (D05/F19,F20) (#227) | 2bf31c211664 |
| 2026-07-09 | e2e | single-session pipeline cross-surface capstone (campaign W4) (#220) | 032f170c0b65 |
| 2026-07-06 | e2e | project-delete cascade regression guard (#200 follow-up) (#202) | 8f538bc071d8 |
| 2026-06-30 | compliance | empirical E2E coverage for both Grade render sites + graceful absence (FR-01.43) (#185) | 738dddc58e34 |
| 2026-06-23 | terminal | real-browser E2E proving the renderer override switches WebGL<->DOM (#172) | 37a39ae8ef3c |
| 2026-06-20 | terminal | split useTerminalResize.test.ts under the 300-LOC guideline (#165) | 9499eba74590 |
| 2026-06-18 | terminal | split WS-liveness specs under the 300-LOC guideline (#160) | b682e6a7f7de |
| 2026-06-09 | campaigns | split loop-state annotation tests to clear the 300-LOC ceiling | c2b328d42c9f |
| 2026-06-08 | triage | split union read tests into triage-store.union.test.ts | 431e40b6b62b |
| 2026-06-07 | terminal | empirically reproduce touch-scroll alt-buffer no-op (ADR-131) | 626b9989891b |
| 2026-06-05 | campaigns | split selector tests into campaignsApi.selectors.test.ts | 3281bc527a14 |
| 2026-05-31 | terminal | prove WS heartbeat reaps a dead writer + promotes the reader (real sockets) | 09027b20ee11 |
| 2026-05-27 | terminal | split ws-upgrade-handler.test.ts to clear bloat gate | 4f73c063778b |
| 2026-05-27 | terminal | remove wait-for-first-ready workaround from C5 smoke spec | 31e1f23ce501 |
| 2026-05-27 | external | commit C2 API contract sweep as tracked vitest suite | 6d86a69c7ea1 |
| 2026-05-27 | terminal | add Campaign-C/C5 split E2E smoke for ADR-068-A1 auto-execute | 85e75eb18777 |
| 2026-05-23 | terminal | empirical F0.5 evidence for mouse-mode banner + Shift+Drag bypass | 633eacf200f9 |
| 2026-05-12 | client | post-campaign E2E matrix for task types × scenarios (ADR-090) | 0c9e517499e7 |
| 2026-05-13 | e2e | migrate readXtermRows helper from DOM-locator to buffer-peek | f09b669220b8 |
| 2026-05-08 | e2e | v0.8.7 Spec 83 — empirical regression for AC-1/2/3/4 | 465f638fcb3e |
| 2026-05-07 | e2e | Spec 81 — v0.8.5 terminal fixes empirical regression (AC-1/AC-4/AC-6) | 7eefa72ab1fa |
| 2026-05-06 | e2e | Spec 77 — fixture timing fix found by live smoke run | e1daa300c22c |
| 2026-04-20 | webui | iterate 2.5 — bump spec 33 + 37c tolerances for full-suite | f33f9d70f991 |
| 2026-04-11 | — | complete test phase — 299 unit tests, 5 E2E tests, smoke PASS | 8741d7487b3d |
| 2026-04-11 | e2e | set up Playwright with E2E specs and smoke test results | 7aba77a0232f |

### Refactoring (refactor) — 37 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-10-09 | client | split two oversize files under bloat limit (H1) (#515) | a290d2b25ce7 |
| 2026-09-29 | campaigns | extract pure campaign selectors (#497) | 5a603164bd6e |
| 2026-09-01 | security | swap Tier-3 PR-review gate to GLM 5.3 with reused ZDR routing (#408) | 2d4eb255d44e |
| 2026-09-01 | security | swap Tier-3 PR-review gate to DeepSeek with reused ZDR routing (#407) | 254e52c978c9 |
| 2026-08-10 | compliance | reconcile stale audit findings (#359) | 8ba78d97be5c |
| 2026-08-01 | spawn | extract core/win32-spawn.ts, drop the dead async probe, pin win32 path semantics (#342) | 8e6fec70c3a2 |
| 2026-07-16 | chrome | anthracite sidebar + uniform 92px PageHead + closed type scale + self-hosted fonts (A05, FR-01.48) (#261) | 9eebd2a6f68f |
| 2026-07-16 | theme | colour sweep onto Weather-Deck tokens (A04, FR-01.48) (#260) | 1fe0f595cbce |
| 2026-07-14 | modals | give the bounded-scroll-container invariant one carrier + a ratchet (#251) | 95f005877705 |
| 2026-07-07 | ci | consume the diff-coverage gate from the shipwright composite action (#210) | 1364e8290f1e |
| 2026-07-06 | wizard | remove Add-Project Paste button; guide manual path paste (#196) | 00bc3ab81f37 |
| 2026-06-23 | terminal | extract safeFit into safe-fit.ts to keep useTerminalResize under 300 LOC (#168) | dd7f74681f0b |
| 2026-05-30 | smartviewer | extract PathStrip to drop SmartViewer under the 300-LOC limit | 73736dcaeebe |
| 2026-05-30 | — | rename project config dir .webui -> .shipwright-webui | 3e7ff907027a |
| 2026-05-30 | ui | remove Diagnostics launchers section and align Triage header | 82d485d01816 |
| 2026-05-27 | terminal | extract WS-upgrade body from routes.ts (ADR-103 retirement #1) | e5cc1f069dd3 |
| 2026-05-26 | client | split BubbleTranscript into stable-props sub-modules | 1295ba1607d3 |
| 2026-05-26 | client | split EmbeddedTerminal into shell + 7 sub-modules (Campaign C / C5) | 99a5dd16c0a1 |
| 2026-05-26 | client | split NewIssueModal into shell + mode-specific modals | a4afcac730e5 |
| 2026-05-26 | server | split external/routes.ts into 9 sub-routers + registration shell | 9ec5e67deaaf |
| 2026-05-26 | client | split InboxPage into sections + useInboxData hook | 03b265c103b0 |
| 2026-05-26 | client | split TaskDetailHeader into stable-props sub-components | 0ec979e7bbed |
| 2026-05-23 | compliance | backfill 14 work_completed events for v0.14.0..v0.16.0 | 2a9f2a869d55 |
| 2026-05-22 | compliance | clear F4-F7 doc-hygiene findings (Phase 0f) | 121de1eab413 |
| 2026-05-17 | terminal | remove orphaned Resume-CTA liveness-gate code | 94e9367e183c |
| 2026-05-15 | triage | renumber ADR-104 → ADR-106 (number collision) | a1668172b2b8 |
| 2026-05-15 | triage | white-surface cards + wizard-matched dialogs | 3653d6dacba9 |
| 2026-05-13 | client | refresh NewIssueModal copy to match auto-execute flow | d5be03f7ad5b |
| 2026-05-13 | client,server | upgrade xterm.js 5.5.0 -> 6.0.0 (ADR-097) | bb44972c44ed |
| 2026-05-12 | terminal | retire ADR-069/077/079/086 compensations; snapshot-only replay (ADR-087) | 96522c4945d8 |
| 2026-05-01 | transcript | left-align system chips + suppress autoscroll during user gesture | 20f9684f4348 |
| 2026-05-01 | webui | polish actions-upload — Radix confirm + placeholder dry-run | 8f9dd26ee11a |
| 2026-04-24 | webui | profile-loader 3-tier cascade + bundled profiles snapshot | c01510ee4b70 |
| 2026-04-23 | webui | chat-livetest-2 — 4 follow-ups to ADR-055 live-test | a6ea32535135 |
| 2026-04-23 | webui | chat-followups — 4 follow-ups to ADR-054 chat-rendering-polish | 306c14282bc4 |
| 2026-04-18 | webui/chat | sub-iterate A — assistant-ui renderer foundation | f7b64b4ef893 |
| 2026-04-14 | webui | remove effort/thinking-depth UI and wire-through entirely | 43e8fc8a51ee |

### Other (other) — 18 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-11-30 | — | Release v0.36.0 (#647) | 02ab5636b8d6 |
| 2026-11-30 | — | Release v0.35.0 (#644) | a9c56ef2fdcf |
| 2026-11-17 | — | Release v0.34.0 (#610) | accf88f4bd87 |
| 2026-11-12 | — | Release v0.33.1 (#597) | 816e515ad933 |
| 2026-11-11 | — | Release v0.33.0 (#595) | 189de954ee3f |
| 2026-11-11 | — | Release v0.32.1 (#593) | 4aea7f2279a6 |
| 2026-11-10 | — | Release v0.32.0 (#590) | e9ad0aff64ac |
| 2026-11-04 | — | Release v0.29.0 (#573) | ff8c56e43e14 |
| 2026-10-09 | — | Release v0.28.0 (#519) | 676fe5c80824 |
| 2026-09-07 | — | iterate(w4): tag-backfill — 1196 tests, 15.75%->31.97% coverage (#437) | 1a5c3df339a5 |
| 2026-09-07 | — | iterate(w2): form-convergence — Origin->Basis, Layers column, 29-vs-35 diagnosis (#435) | e3bbc1edcd38 |
| 2026-09-06 | — | Release v0.27.0 (#424) | c9d3170c8394 |
| 2026-08-11 | — | MIS-2: replace Mission narrator with activity feed (#363) | 894efb22ec5b |
| 2026-08-08 | — | Release v0.24.0 (#354) | fe9ae487bd9c |
| 2026-05-01 | — | Revert "Merge iterate/overflow-anchor-virtualized: disable browser scroll-anchoring in virtualized branch (ADR-063)" | a3de45595930 |
| 2026-04-23 | — | iterate 3.9 — E2E spec backlog cleanup + TaskCard menu-bubbling fix (#9) | f8f89f135182 |
| 2026-04-22 | — | iterate 3.8 — post-iterate-3 cleanup (E2E + scrollbar gutter) (#8) | d58cb21c8b5f |
| 2026-04-17 | — | poc: assistant-ui migration probe (branch poc/assistant-ui-migration) | f8ea3f403df8 |

### CI/CD (ci) — 8 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-07-15 | visual | add on-demand baseline regeneration for repaint sub-iterates (#255) | 6d5a325dadcc |
| 2026-07-07 | — | add a warn-only diff-coverage gate (client + server) (#205) | b449fbedd025 |
| 2026-07-01 | security | least-privilege GITHUB_TOKEN permissions per workflow (#191) | c864d63f9838 |
| 2026-06-12 | review | migrate WebUI PR review to OpenRouter Tier-3 (align to monorepo B4.5) (#125) | 8bace6de63e3 |
| 2026-06-05 | security | checkout at fetch-depth 1 (no scanner reads git history) | 8d73f3d5d5f8 |
| 2026-06-02 | security | add CodeQL workflow (javascript-typescript) | 0a42fb366386 |
| 2026-06-02 | security | activate Security Scan on PRs + weekly schedule | b11a7e5bb7c6 |
| 2026-06-02 | — | pin create-or-update-comment to SHA and verify gitleaks download | 0d152274b995 |

### Performance (perf) — 5 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-07-23 | transcript | parse only the appended delta each poll, not the whole log (FR-01.66) (#319) | ccb515ecdc43 |
| 2026-07-22 | transcript | the pane asks for the delta, and a poll walks the disk once (FR-01.02) (#318) | 9e31a1a9d590 |
| 2026-07-22 | transcript | read only the byte range the caller asked for (FR-01.66) (#313) | e96274fe2478 |
| 2026-07-21 | mission | pay the run-identity scan once per task, not once per poll (FR-01.66) (#311) | 835393c7a3cf |
| 2026-07-21 | mission | run resolver git off the event loop + cache root-set/event-log reads (FR-01.66) (#302) | 20285143cda9 |

### Build (build) — 2 commits

| Date | Scope | Description | Commit |
|------|-------|-------------|--------|
| 2026-11-05 | release | sync package-lock.json files with package.json at release (#579) | 6bb0cf3889a8 |
| 2026-04-26 | webui | autostart script builds server too + launches via node | 6fbc5c517ed1 |

## AI Attribution

| Metric | Value |
|--------|-------|
| Total commits | 1087 |
| AI-assisted commits | 1013 |
| Human-authored commits | 74 |

