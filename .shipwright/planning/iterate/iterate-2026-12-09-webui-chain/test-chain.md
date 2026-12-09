# Requirement to test chain (U9d, iterate-2026-12-09-webui-chain)

Source: `.shipwright/planning/01-adopted/spec.md` and the test files of this tree, read statically on 9 December 2026, base commit 90e622f23. This is a snapshot of that moment: nothing reads or maintains it. The static reading was afterwards compared with a real test run (see below).

## Result

Of 597 live criterion bullets: **538 backed**, **33 partly backed**, **19 with no test**, 3 without a behaviour of their own, 4 skipped because an open pull request rewrites them. No test was removed. A requirement is claimed at requirement level (`@covers FR-01.NN`); criteria carry no ids, so "claimed" below means "a test that asserts it is tagged with its requirement".

Of the 538 backed criteria, 411 have a claiming test and 127 are asserted only by untagged tests. 65 rest only on browser tests that CI does not run (CI runs the `@smoke` browser tests and the visual suite); 0 rest only on conditional tests.

| class | tests | files holding tests of that class |
|---|---|---|
| bound | 6696 | 893 fully bound |
| module_anchored | 3839 | 441 |
| uncertain | 1247 | 217 |
| gate_or_hook | 753 | 88 |
| candidate | 284 | 26 |
| orphan | 0 | 0 |
| total | 12819 | 1665 |

## How this was checked, and how far it holds

- Tests, tags, skips and imports were read with a TypeScript parser. Counts are test declarations; parameterised tests count once.
- For each criterion a script ranked candidate tests; the verdict was then judged by hand, **mostly by test title**. A `B` therefore means "a test with this title and place asserts it", not "every clause of the sentence was traced into the test body". Test bodies or the source were read where the title left doubt, which is where most `P` and `N` come from. An `N` rests on text search plus reading and can be wrong where a test asserts a behaviour in different words.
- **Sample check of the `B` verdicts:** 30 of them were drawn at random (seed 20261209) and the body of the first listed test was read. 27 held as listed; 2 held only together with a test that was missing from the list (added); 1 did not hold and is now `P` (#219). The sample suggests that a few percent of the `B` verdicts claim more than their test asserts; treat a single `B` as a pointer, not as proof.
- **Compared with a real run** on 9 December 2026 (client 6,018 passed; server 6,645 passed, 53 skipped; installer 292 passed, 2 skipped; repository scripts 785 passed, 65 skipped): every `B` criterion that does not rest on browser tests alone has at least one listed test that ran and passed. Browser tests were not run (the test environment lacks the browser libraries).
- **The doubt review found four more verdicts that claimed too much** (#47, #131, #517 now `P`; #521 now lists the unit test that runs in CI). All four are server or safety criteria that a test covers only in part. The list of criteria resting on browser tests only is the weakest figure here: those tests often fake the server, and a CI unit test may also cover a criterion on that list; its count is an upper bound. Tags that bind for the first time after this clean-up (about 20, mostly FR-01.51 on tests that sat below a prose comment) were looked at for fit; the readiness-probe tests fit the requirement's readiness check, and the one loose fit (the empty-state New task button in `TaskBoardPage`) was turned back into a plain comment.
- A script checked that every `B` criterion has at least one listed test containing an assertion; the one exception delegates it to a shared helper.
- No requirement lost a claiming test through the clean-up: the traceability collector was run on the base commit and on this tree (6,314 bindings before, 6,337 after; the gain comes from tags that now bind).
- Classes of untagged tests are assigned per file: `gate_or_hook` = build, deploy, repository-invariant and sync tests; `uncertain` = browser tests, tests that read files, start processes or import dynamically; `module_anchored` = reaches a module a bound test reaches; `candidate` = none of these. `orphan` is empty: no test imports a module that no longer exists.

## Removed tests and votes

None, so no panel vote was run. The reference and last-test conditions were checked with text search and the import graph, not by eye. A candidate may be removed only if Opus, GPT and GLM all say remove and the mechanical conditions hold; removal is permitted, never required. All 26 candidate files fail a condition or protect live behaviour:

- Only test of its module: `ModeBadge`, `useViewerTabs`, `auqStallInstrumentation`, `collapseAskUserQuestion`, `foldToolResults`, `formatModelLabel`, `intentGuards` (client). None of these modules has a production importer: dead product code, out of scope here.
- Removing the whole group would leave a module untested: `resolveNetworkProfile`, `resolveProxyTarget` (two files), `resolveTailscaleIp`, `resolveViteHost` (dev-server host and proxy, FR-01.31 behaviour).
- Protect live behaviour, kept: the nine `bootstrapper/test` candidate files (the installer users run; three are named by `scripts/ci/tests/test_bootstrapper_ci_job.py`), `phaseMapping`, `mergeCommitted`, `chatStore`, `turnStatusStore`, `virtualizerSizeCache`. `useSSE` and `usePhaseMapping`, the only importers of four of these modules, have no importer themselves: probably dead code, to be decided with the code.

## Requirements that are too broad (proposals only, nothing applied)

| requirement | today | proposed split |
|---|---|---|
| FR-01.30 Triage tab & promote | 95 criteria | list and rows (layout, lanes, filters, summary); item actions (promote, dismiss, snooze, park, amend); start work from a finding (Fix now, Start campaign); delivery and origin state (pending, behind origin) |
| FR-01.71 Organization overview for AI leads | 83 criteria | Org page and chart with archive/restore; proposed decisions (countersign, reject, evidence); assistant page (settings, skill, learnings); approvals, messages and watcher proposals in the Inbox; the operator-secret write guard |
| FR-01.28 Embedded terminal | 56 criteria | session lifetime and viewer roles; scrollback and replay; privacy notice and history; copy, paste and links |
| FR-01.38 Responsive tablet / phone layout | 56 criteria | shell and navigation per device; screen-specific behaviour moved to the screen's own requirement; installed-app appearance; **web-app delivery** (size budget, safe swap on update, caching, missing-file answer), which is not responsive layout at all |
| FR-01.66 Mission view | 28 criteria, requirement row of about 10,900 characters | run identity and artifacts; activity feed; lifecycle stage; the guided front door (five criteria that belong to FR-01.51) |

## Missing criteria

- Eleven live requirements have no acceptance criterion at all, although tests claim them: FR-01.37, 01.45, 01.47, 01.48, 01.49, 01.50, 01.51, 01.64, 01.65, 01.72, 01.73.
- Installer (FR-01.49): the `bootstrapper` tests protect what the user sees on install and update (prerequisite refusal, attach or swap of a running app, version check). The requirement row describes this; no criterion does.
- The task form's surface colour and the contrast of its secondary text are pinned by `client/src/components/external/NewIssueModal/ModalShell.test.tsx` and stated by no criterion.
- **Weak fits, kept (judgement call, flagged):** the nine `@covers FR-01.38` tags in `client/src/components/external/NewIssueModal/ModalShell.test.tsx` (header icon and title, close button, Esc hint, disabled Save and Launch, error bar, submit type, Escape closing, Save calling submit). No criterion of the responsive-layout requirement states them. They stay as at base because the tag gate refuses to drop a tag that was there at base and has no honest exemption code. The tenth tag, on the form-colour test, sits above a comment block and binds nothing, as at base.
- Resume on a live session asks for confirmation before the command is typed; no requirement states it (also noted by U9c, question `resume-on-live`).
- Only the behaviour of candidate tests and what surfaced while judging criteria was looked at; the 3839 module-anchored tests were not read for unstated behaviour.

## Observations for the operator (nothing changed)

- Criteria that no longer match the product: #107 (Codex implementation-model field; the test asserts the field is not shown), #153 (chunked replay; a browser test asserts it is never sent), #149 (terminal closed with the last viewer; U9c `terminal-lifetime`).
- Four criteria about the file viewer (spec lines around 299 to 303) sit under FR-01.04 Inbox.
- Browser tests that assert a replaced layout, kept: `client/e2e/flows/triage-restyle.spec.ts`, `triage-polish-r3.spec.ts` (both changed by open pull request 715; U9c `stale-e2e`).
- Open pull requests 713, 715 and 716 change the FR-01.38 row, add criteria and (715) rewrite four FR-01.30 criteria. Their test files were not edited and are listed at the end. The criteria they add are not part of this audit, and verdicts that rest on their test files describe the state before they merge.

## Clean-up done (tags, names and comments only)

- One tag with a folded id (`FR-01.63` to `FR-01.04`).
- Tags the traceability collector could not bind: 74 before, 24 after. Moved or merged to the line above their test, redundant file-header and hook tags removed, tags naming an iterate instead of a requirement turned into plain comments, and one file-header claim moved onto its two `describe` blocks.
- Of the 24 left, 8 sit in files of an open pull request; 1 is the ModalShell form-colour tag above a comment block; 15 sit above forms the collector cannot bind (`describe.runIf`, `it.skipIf(...)(`, `it(name)` with a variable title, `it.each` over lines): a collector limit in the framework, not a wrong tag.
- Folded requirement ids in test names now name the surviving requirement (for example FR-01.44 to FR-01.28, FR-01.36 to FR-01.33, FR-01.63 to FR-01.04, as the spec's fold map says; one title and four file-header comments said FR-01.34 for markdown-editor tests, a misused id, corrected to FR-01.35); ids of an older numbering (`FR-03.*`) that resolve to nothing were removed from names and comments.
- Left on purpose: folded ids in comments (the spec's fold map says they stay), `FR-04.*` (another tool's requirement ids), fixture ids, and the fold-map test.
- The two FR-01.51 tags in `server/src/external/launch/runtime-chokepoint.probe.test.ts` (Codex CLI not on PATH) were moved to FR-01.74, whose criteria state that case (only the first binds: the second sits above a 5-line comment and above `it.skipIf`, which the collector cannot bind); the empty-state New task test in `TaskBoardPage.test.tsx` stays untagged.
- No tag was added to give an untagged test a home.
- The generated ledger `.shipwright/compliance/test-traceability.json` still carries seven old test titles until it is next regenerated from a test run; it is not edited by hand.


## Criteria with no test (19)

| # | FR | spec line | criterion (start) | why | tests |
|---|---|---|---|---|---|
| 12 | FR-01.01 | 269 | Given the filter for assistant tasks on the Task Board, when it opens, then it is headed Assistants. | no test asserts the Assistants heading of the filter | - |
| 62 | FR-01.10 | 343 | Given a `Launch` click triggers a pending auto-launch, when `socket.role === "reader"` after WS handshake ... | no test exercises cancelLaunch (reader role, leaving the page, 30 s) | - |
| 63 | FR-01.10 | 344 | Given a `Launch` click is in flight (`launchMut.isLoading // pendingLaunch !== null`), when the user clicks ... | no test asserts the disabled button during a launch or the one-injection-per-token guard | - |
| 103 | FR-01.04 | 465 | Given a pending inbox row, when the client POSTs `/dismiss`, then the next inbox call no longer includes that ... | no dismiss route and no dismiss test (U9c question inbox-dismiss) | - |
| 169 | FR-01.28 | 564 | Given the privacy disclosure footer renders, when the copy displays, then it includes a second informational ... | no test asserts the image-cache sentence | - |
| 197 | FR-01.28 | 600 | Given the terminal spike probes kept in the repository, when the product or CI runs, then none of them runs; ... | no test pins that the spike probes never run | - |
| 207 | FR-01.29 | 612 | Given `SHIPWRIGHT_DEBUG_PASTE_TIMING=1`, when a paste-image roundtrip fires, then the server logs structured ... | no test of the paste timing log | - |
| 221 | FR-01.30 | 628 | Given the triage tab is active, when 30 s elapse, then the items list + counts re-fetch automatically. No FS ... | no test of the 30 s refetch | - |
| 222 | FR-01.30 | 629 | Given the user navigates away from `/triage`, when polling normally would fire, then the hooks' enabled-flag ... | no test that leaving the page stops the item queries | - |
| 224 | FR-01.30 | 631 | Given a Promote body with bad input (missing triageId / bad priority enum / non-array tags / non-string in ... | none of the listed bad inputs is tested (only the description cap) | - |
| 226 | FR-01.30 | 633 | Given the projectId in the URL resolves to a synthesized "Unassigned" pseudo-project, when any ... | no test of 404 for the Unassigned pseudo-project on triage routes | - |
| 259 | FR-01.30 | 669 | Given the quick-edit and help popovers on a short window, when they are taller than the space available, then ... | no test of scrolling inside a tall popover | - |
| 266 | FR-01.30 | 676 | Writer newline guard + the two halves composing on a lost race — ... | the named file and the writer it tested were removed (U9c question test-pointers) | - |
| 279 | FR-01.30 | 689 | Card white-surface + shadow class guards — `client/src/components/triage/TriageItemCard.test.tsx` | the card component and its test were removed (U9c question test-pointers) | - |
| 288 | FR-01.30 | 698 | Filter/sort bar composition (WCAG 2.5.3 accessible-name composition, aria-pressed wiring) — ... | the three named component test files were removed with the page redesign; no test asserts the accessible-name composition (U9c question test-pointers) | - |
| 293 | FR-01.30 | 703 | `appendAmendEvent` write path — delta-only line shape, JSON.stringify escaping, header/directory bootstrap, ... | appendAmendEvent and its test were removed (U9c question test-pointers) | - |
| 375 | FR-01.38 | 1001 | Given the Command Center added again to the home screen of an Apple phone or tablet, when a person opens it ... | the criterion itself says the owner checks it on real devices; automated tests only cover icons and the status-bar declaration | - |
| 386 | FR-01.38 | 1012 | Given a phone or tablet, when the Task Board is shown, then at most 12 pixels plus the bottom edge of the ... | no test measures the space below the board | - |
| 596 | FR-01.43 | 1059 | Read-only: this iterate adds NO write surface under `.shipwright/`. Added by | "adds no write surface" is a statement about one change; no test pins it | - |

## Criteria whose claim is only partly backed (33)

| # | FR | spec line | criterion (start) | why | tests |
|---|---|---|---|---|---|
| 14 | FR-01.02 | 275 | Given the user lands on TaskDetail, when the header CTA cluster renders, then it shows a state-aware primary ... | Open Terminal, Relaunch and Stop session do not exist in the source (U9c question resume-on-live) | client/src/components/external/TaskDetailHeader.test.tsx:199 (no claim)<br>client/src/components/external/TaskDetailHeader.test.tsx:296 (no claim) |
| 16 | FR-01.02 | 279 | Given a TaskDetail mounts, when the user toggles between `Transcript` and `Terminal`, then the selection is ... | no test of a persisted view choice or of lazy loading; the toggle was partly superseded | client/e2e/flows/73-embedded-terminal.spec.ts:233 (no claim) (not in CI) |
| 21 | FR-01.03 | 286 | Given the user fills the wizard with a valid project path, when they submit, then a new project row is ... | project creation asserted (server/src/routes/projects.test.ts:70); lock-guarded write and sidebar selector not asserted | server/src/routes/projects.test.ts:70 (no claim) |
| 24 | FR-01.04 | 292 | Given a task has emitted an AskUserQuestion that the user has not answered in their terminal, when they open ... | the dismiss action no longer exists in the app (U9c question inbox-dismiss); no test asserts it | client/src/pages/inbox/InboxCard.terminalFallback.test.tsx:77 |
| 31 | FR-01.04 | 299 | Given the transcript contains a `pr-link` event, when TaskDetail renders it, then the PR card renders at the ... | tests assert PrLinkCard and the pr-status route in isolation; the card is not mounted in the app (U9c question pr-pill) | client/src/components/external/BubbleTranscript/PrLinkCard.test.tsx:51 (no claim)<br>server/src/external/pr-status/routes.test.ts:8 (no claim) |
| 34 | FR-01.04 | 302 | Given an `.html` / `.htm` project file is selected, when the SmartViewer renders it, then it shows a Preview ... | no test that terminal http links open in a new tab | client/src/components/external/SmartViewer/HtmlRenderer.test.tsx:40 (no claim)<br>client/e2e/flows/smartviewer-html-render.spec.ts:23 (no claim) (not in CI) |
| 37 | FR-01.05 | 307 | Given a Claude CLI is on PATH, when the user opens `/diagnostics`, then it shows the detected version, ... | profile folder and sample commands are no longer shown and no test asserts them (U9c question diagnostics-content) | client/e2e/flows/97-diagnostics-real-cli-probe.spec.ts:38 (not in CI)<br>server/src/routes/diagnostics.cli-context.test.ts:66 |
| 43 | FR-01.01 | 319 | Given a POST body that additionally carries any of `poFeedback`, `claimToken`, `claimedBy`, `claimedAt`, ... | only poFeedback is asserted as dropped on create; claim fields, leadHandoff, promotedFromTriageId are not | server/src/external/routes.lead-fields-tag-filter-create.test.ts:65 |
| 47 | FR-01.01 | 323 | Given a POST body whose `description` exceeds 6,000 characters (measured on the raw string, before trimming), ... | the rejection status and body are asserted; "before the task is stored" is not asserted on create (the edit route test does assert it); the exact-cap case is server/src/external/routes.description-length-cap.test.ts:41 | server/src/external/routes.description-length-cap.test.ts:49 (no claim)<br>server/src/external/routes.description-length-cap.test.ts:41 (no claim) |
| 65 | FR-01.10 | 346 | Given a `Launch` (or `Resume`) is about to inject, when the EmbeddedTerminal renders the pre-injection state, ... | client/e2e/flows/97-terminal-preview-banner-height-cap.spec.ts only asserts the preview clears; text, collapse and success state not asserted (U9c question about-to-run) | client/e2e/flows/97-terminal-preview-banner-height-cap.spec.ts (no claim) (not in CI) |
| 107 | FR-01.16 | 473 | Given a Codex-runtime iterate's New Iterate More options panel, when it renders, then Implementation model ... | the first test says Codex shows NO implementation-model field, the criterion says it does: criterion text stale | client/src/components/external/NewIssueModal/NewIterateModal.codex-model.test.tsx:40 (no claim)<br>client/src/components/external/NewIssueModal/NewIterateModal.codex-model.test.tsx:50 (no claim) |
| 109 | FR-01.16 | 475 | Given the bundled `default-actions.json` is consumed (no project override OR override defers to bundled ... | the validator is asserted; that the bundled actions carry the five field names is not | server/src/external/actions-schema-validation.test.ts:136 (no claim) |
| 131 | FR-01.02 | 505 | Given a path under the project root, when the client GETs `/file?path=README.md`, then it returns the ... | server/src/external/file-route.test.ts:150 asserts the content-type hint; the symlink rule is tested on the guard only (server/src/core/path-guard.test.ts:168 returns early where a symlink cannot be created), not through the file route | server/src/core/path-guard.test.ts:168 (no claim)<br>server/src/external/file-route.test.ts:150 (no claim) |
| 133 | FR-01.05 | 511 | Given a server with a Claude CLI on PATH, when the client GETs `/api/diagnostics`, then the response carries ... | profile folder and sample commands no longer exist (U9c question diagnostics-content) | server/src/routes/diagnostics.cli-context.test.ts:66 |
| 139 | FR-01.03 | 523 | Given an existing project, when the client PATCHes a new profile, then the registry persists the change and ... | preview capability is asserted per profile, not its re-evaluation after a profile PATCH | server/src/core/project-manager.layout.test.ts:116 |
| 149 | FR-01.28 | 544 | Given a pty exists, when the LAST WS connection closes, then the pty is killed automatically (no orphan tab ... | the claimed test asserts the opposite (shell survives the last viewer; U9c question terminal-lifetime) | server/src/terminal/pty-manager.test.ts:366 |
| 153 | FR-01.28 | 548 | Given a fresh WS attach with scrollback present on disk, when `onOpen` runs, then it (1) attaches + ... | the chunked replay no longer exists; client/e2e/flows/v0-9-5-replay-snapshot-envelope.spec.ts asserts it is never sent: criterion obsolete | client/e2e/flows/v0-9-5-replay-snapshot-envelope.spec.ts (no claim) (not in CI) |
| 160 | FR-01.28 | 555 | Given the Terminal tab is open on a task with scrollback bytes, when the user looks at the privacy disclosure ... | client/e2e/flows/117-task-detail-app.spec.ts:233 asserts the notice is visible; retention, path, warning and clear shortcut not asserted (U9c question clear-shortcut) | client/e2e/flows/117-task-detail-app.spec.ts:233 (no claim) (not in CI) |
| 163 | FR-01.28 | 558 | Given the embedded-terminal WS reaches `ready=true`, when the disclosure footer renders, then the copy ... | the values in the ready message are asserted, the footer wording is not | client/e2e/flows/79-v0.8.2-polish-smoke.spec.ts:255 (no claim) (not in CI) |
| 181 | FR-01.28 | 584 | Component wiring — handler registered once, Ctrl+V → `term.paste()`, non-secure paste-hint pill, Ctrl+C copy ... | no test for a Ctrl+C copy or a Copied notice: the feature was removed (U9c question test-pointers) | client/src/components/terminal/EmbeddedTerminal.test.tsx:426 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:601 (no claim) |
| 182 | FR-01.28 | 585 | Real-browser Ctrl+V multi-line paste fidelity + Ctrl+C copy round-trip — ... | no Ctrl+C copy round-trip: the feature was removed (U9c question test-pointers) | client/e2e/flows/terminal-copy-paste.spec.ts:86 (no claim) (not in CI) |
| 189 | FR-01.28 | 592 | Replay-on-attach end-to-end: pause → read → chunked replay → flush liveBuffer → resume — ... | the named file routes.replay.test.ts does not exist and the chunked replay it describes is retired (U9c question test-pointers) | client/e2e/flows/85-v0.8.9-replay-pushdown-to-scrollback.spec.ts:117 (no claim) (not in CI) |
| 191 | FR-01.28 | 594 | Stop preserves history; Clear destroys; Disabled mode (MAX_BYTES=0) bypasses; auto-launch via WS data-frame ... | reader-role, page-unmount and 30 s cancel paths and token dedup are not in the named e2e file | client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:167 (no claim) (not in CI)<br>server/src/terminal/pty-scrollback-integration.test.ts:153 (no claim)<br>client/e2e/flows/terminal-byte-path-guard.spec.ts:70 (no claim) |
| 193 | FR-01.28 | 596 | Given a click on an outside-project path the session does not evidence, when the session-file route answers ... | in the real browser an unevidenced file is not a link and shows no notice (e2e 106); the notice is only unit-tested for a refusal at click time | client/src/components/terminal/useTerminalFileLinks.test.tsx:33 |
| 201 | FR-01.29 | 606 | Given a payload whose Content-Length exceeds 9 MiB, when the client POSTs `/paste-image`, then the server ... | size limit asserted on the writer; the 413 before buffering is not | server/src/terminal/image-paste.test.ts:56 |
| 203 | FR-01.29 | 608 | Given `<cwd>/.gitignore` exists, when the client POSTs `/append-gitignore`, then `.shipwright-webui/` is ... | the symlink-escape refusal is not asserted | server/src/terminal/image-paste.test.ts:227<br>server/src/terminal/image-paste.test.ts:209 |
| 217 | FR-01.30 | 624 | Given the user clicks Promote, fills priority + domain (pre-filled from ... | the automatically merged tags are not asserted by any server test | client/src/components/triage/PromoteModal.test.tsx:83 |
| 219 | FR-01.30 | 626 | Given two operators (or two tabs) hit Promote on the same triage item simultaneously, when the second request ... | no test promotes an already promoted item and expects the 409 and no second task; the 409 is asserted only against a competing dismiss or snooze (server/src/routes/triage-cli-routes.test.ts:190) | server/src/routes/triage-cli-routes.test.ts:136<br>server/src/routes/triage-cli-routes.test.ts:190 |
| 281 | FR-01.30 | 691 | Real-browser visual regression — card white-surface + shadow + dialog surface tokens via computed-style ... | the browser test asserts white cards that no longer exist (U9c question stale-e2e) | client/e2e/flows/triage-restyle.spec.ts:98 (not in CI)<br>client/e2e/flows/triage-restyle.spec.ts:118 (not in CI) |
| 291 | FR-01.30 | 701 | End-to-end against a real built stack: Priority-exclude + all-filtered-out banner + Clear-filters, two-level ... | the named browser file does not exist; no browser test of the combined filter, sort and parked flow beyond triage-redesign (U9c) | client/src/pages/TriagePage.test.tsx:241<br>client/src/lib/triageBoardModel.test.ts:39 |
| 295 | FR-01.30 | 705 | `POST /api/triage/:projectId/amend` route: happy path (single + multi-field), 400 contentless, 400 invalid ... | the named route test was removed; only the CLI-routes happy path for amend remains, not the 400/404/409/503 matrix | server/src/types/triage-schema-sync.test.ts:66 |
| 380 | FR-01.38 | 1006 | Given the Command Center as a whole fails to draw, not only one screen, when the error appears on a touch ... | message and Reload asserted; the light ground for a whole-app failure is not | client/src/components/common/RouteError.test.tsx:19 |
| 517 | FR-01.71 | 1846 | Given a sandboxed page, such as an agent-written design review, sends a request whose origin is the literal ... | the policy, the cross-origin echo and the operator and org write guards are tested; no test sends the null origin to the terminal connection upgrade | server/src/lib/resolveTrustedOrigins.null-origin.test.ts:75<br>server/src/routes/__tests__/org-cli-read-gate.test.ts:86<br>server/src/routes/__tests__/org-approvals.hardening.test.ts:183 |

## Criteria without a behaviour of their own, or skipped for an open pull request (7)

| # | FR | spec line | criterion (start) | why | tests |
|---|---|---|---|---|---|
| 233 | FR-01.30 | 643 | Given a triage item whose `append` lives only in the outbox, when the operator Dismisses / Snoozes / Promotes ... | superseded: the Shipwright triage tool chooses the file; no Command Center behaviour is left to assert | - |
| 236 | FR-01.30 | 646 | Given the WebUI appends a status event (Promote / Dismiss / Snooze) to a triage file whose last byte is not a ... | superseded: the Command Center no longer appends to triage files | - |
| 257 | FR-01.30 | 667 | Given the Triage page and a triage item's detail dialog, when they are shown, then both use the same grey ... | changed by open pull request 715 | - |
| 301 | FR-01.30 | 711 | Given the Triage page, when it shows items, then each project is its own dark lane holding one row per item ... | changed by open pull request 715 | - |
| 303 | FR-01.30 | 713 | Given a Triage row on a wide screen with a mouse, when the operator hovers or focuses the row, then its ... | changed by open pull request 715 | - |
| 308 | FR-01.30 | 718 | Given the Triage page, when it is shown, then the summary above the list is one row of compact filter pills ... | changed by open pull request 715 | - |
| 597 | FR-01.66 | 1145 | Scenarios 1/3/4/5 keep today's behaviour verbatim (this is additive for the iterate | change note ("additive, terminal unchanged"), not a testable behaviour of its own | - |

## Backed, but no listed test claims the requirement (asserted, not claimed; no tag added) (127)

- FR-01.01: #3, #6, #8, #41, #45, #46, #49, #50, #51, #52, #53, #54, #55, #57, #58, #59, #104, #118, #119, #120, #121, #122, #123
- FR-01.02: #13, #17, #93, #94, #95, #96, #97, #98, #99, #125, #126, #127, #128, #129, #130
- FR-01.03: #22, #135, #141
- FR-01.04: #32, #33, #35
- FR-01.05: #40
- FR-01.10: #60, #61, #64, #66, #67, #68, #69, #70, #87, #88, #89, #90, #91, #92
- FR-01.16: #106, #110, #132
- FR-01.27: #593
- FR-01.28: #143, #144, #145, #147, #154, #161, #162, #164, #165, #166, #167, #168, #170, #171, #172, #173, #176, #177, #178, #179, #187
- FR-01.29: #204, #205, #206, #208, #213, #214
- FR-01.30: #225, #227, #232, #237, #265, #267, #268, #269, #274, #275, #278, #283, #284, #294, #296, #299, #300
- FR-01.33: #320, #321, #326, #338
- FR-01.43: #411
- FR-01.66: #437, #438, #439, #440, #441
- FR-01.70: #445, #446, #447
- FR-01.71: #507, #512, #513, #522
- FR-01.74: #536, #537, #538

## Backed only by browser tests that CI does not run (65)

- FR-01.01: #6, #10
- FR-01.28: #143, #145, #161, #162, #166, #168, #187, #196
- FR-01.30: #216, #223, #239, #242, #254, #286, #298, #304
- FR-01.33: #317, #319, #321, #323
- FR-01.38: #351, #354, #355, #356, #358, #360, #362, #363, #364, #365, #366, #371, #373, #378, #381, #388, #394, #395, #398, #399, #400, #401, #402, #403, #404, #405, #406
- FR-01.66: #427, #431, #432
- FR-01.71: #450, #454, #458, #461, #500, #524, #525, #526, #527, #528, #529, #531
- FR-01.74: #532

## Backed only by tests that run under a condition (0)


## Every criterion and its tests

Verdict: B backed, P partly, N none, S no behaviour of its own, O open pull request. `(no claim)` = the test carries no tag for this requirement.

| # | FR | spec line | verdict | tests |
|---|---|---|---|---|
| 1 | FR-01.01 | 258 | B | client/src/components/external/TaskCard.test.tsx:361<br>client/src/components/external/TaskCard.test.tsx:367<br>client/e2e/flows/41-delete-active-task.spec.ts (no claim) (not in CI) |
| 2 | FR-01.01 | 259 | B | client/src/components/external/MasterTaskCard.test.tsx:571 (no claim)<br>client/src/components/external/MasterTaskCard.test.tsx:617 (no claim)<br>client/src/components/external/TaskCardLeadExpander.test.tsx:68 |
| 3 | FR-01.01 | 260 | B | client/src/components/external/TaskCard.test.tsx:240 (no claim)<br>client/src/components/external/TaskCard.test.tsx:260 (no claim) |
| 4 | FR-01.01 | 261 | B | client/e2e/flows/move-to-backlog.spec.ts:26 (not in CI)<br>server/src/external/routes.backlog.test.ts:153<br>client/src/components/external/TaskDetailHeader.test.tsx:650<br>client/src/components/external/TaskDetailHeader.test.tsx:625 |
| 5 | FR-01.01 | 262 | B | client/src/components/external/TaskCard.test.tsx:367<br>client/src/components/external/TaskCard.test.tsx:361 |
| 6 | FR-01.01 | 263 | B | client/e2e/flows/reopen-done-task.spec.ts:23 (no claim) (not in CI) |
| 7 | FR-01.01 | 264 | B | client/src/components/external/LeadTagFilter.test.tsx:161<br>client/src/components/external/TaskCard.lead.test.tsx:107<br>client/src/components/external/TaskCardLeadExpander.test.tsx:68 |
| 8 | FR-01.01 | 265 | B | server/src/external/routes.reopen.test.ts:182 (no claim)<br>client/src/lib/boardColumnApi.test.ts:58 (no claim) |
| 9 | FR-01.01 | 266 | B | client/src/components/external/TaskCardAssistantPill.test.tsx:55<br>client/e2e/flows/claim-chip-filter.spec.ts:87 (not in CI) |
| 10 | FR-01.01 | 267 | B | client/e2e/flows/lead-board-surface.spec.ts:218 (not in CI) |
| 11 | FR-01.01 | 268 | B | client/src/components/external/TaskCardAssistantPill.test.tsx:55<br>client/src/styles/tokens.contrast.test.ts (no claim) |
| 12 | FR-01.01 | 269 | N | - |
| 13 | FR-01.02 | 272 | B | client/src/components/external/TaskDetailHeader.phone.test.tsx:126 (no claim)<br>client/src/components/external/EditableTaskTitle.mobile.test.tsx:99 (no claim)<br>client/src/components/external/EditableTaskTitle.mobile.test.tsx:68 (no claim) |
| 14 | FR-01.02 | 275 | P | client/src/components/external/TaskDetailHeader.test.tsx:199 (no claim)<br>client/src/components/external/TaskDetailHeader.test.tsx:296 (no claim) |
| 15 | FR-01.02 | 276 | B | client/src/components/external/FolderTree.test.tsx:232<br>client/src/components/external/FolderTree.test.tsx:80 |
| 16 | FR-01.02 | 279 | P | client/e2e/flows/73-embedded-terminal.spec.ts:233 (no claim) (not in CI) |
| 17 | FR-01.02 | 280 | B | client/e2e/flows/inbox-terminal-prompts.spec.ts:30 (no claim) (not in CI)<br>client/src/pages/TaskDetailPage.test.tsx:194 (no claim) |
| 18 | FR-01.02 | 281 | B | client/e2e/flows/smartviewer-md-relative-images.spec.ts:47 (not in CI)<br>client/src/components/external/SmartViewer/MarkdownRenderer.images.test.tsx:18<br>client/src/components/external/SmartViewer/MarkdownRenderer.images.test.tsx:35 |
| 19 | FR-01.02 | 282 | B | client/e2e/flows/smartviewer-html-anchor-nav.spec.ts:23 (not in CI)<br>client/e2e/flows/smartviewer-html-anchor-nav.spec.ts:45 (not in CI)<br>client/src/components/external/SmartViewer/htmlAnchorNav.test.ts:54<br>client/src/components/external/SmartViewer/htmlAnchorNav.test.ts:46 |
| 20 | FR-01.03 | 285 | B | server/src/test/central-data-default.extra.test.ts:189<br>server/src/test/central-data-default.test.ts:191<br>server/src/test/central-data-default.test.ts:121 |
| 21 | FR-01.03 | 286 | P | server/src/routes/projects.test.ts:70 (no claim) |
| 22 | FR-01.03 | 287 | B | client/src/components/wizard/StackProfileStep.test.tsx:23 (no claim)<br>client/src/components/wizard/StackProfileStep.test.tsx:89 (no claim) |
| 23 | FR-01.03 | 289 | B | client/e2e/flows/config-new-place.spec.ts:32 (not in CI)<br>server/src/core/project-manager.layout.test.ts:50<br>server/src/core/model-tier-config-reader.layout.test.ts:19<br>server/src/core/run-config-reader.layout.test.ts:55 |
| 24 | FR-01.04 | 292 | P | client/src/pages/inbox/InboxCard.terminalFallback.test.tsx:77 |
| 25 | FR-01.04 | 293 | B | server/src/core/inbox-derive.test.ts:149<br>client/e2e/flows/inbox-awaiting-user.spec.ts:108 (not in CI)<br>client/src/pages/InboxPage.test.tsx:434 |
| 26 | FR-01.04 | 294 | B | server/src/external/routes.test.ts:470 (no claim)<br>server/src/core/inbox-derive.test.ts:268 |
| 27 | FR-01.04 | 295 | B | server/src/core/inbox-derive.test.ts:172<br>server/src/core/inbox-derive.test.ts:190 |
| 28 | FR-01.04 | 296 | B | client/src/pages/InboxPage.test.tsx:568<br>server/src/core/terminal-prompt-detect.test.ts:31 (no claim) |
| 29 | FR-01.04 | 297 | B | client/e2e/flows/inbox-phase-gate.spec.ts:22 (not in CI)<br>server/src/external/inbox/_phase-gate.test.ts:46<br>server/src/external/inbox/_phase-gate.test.ts:115 |
| 30 | FR-01.04 | 298 | B | client/src/pages/InboxPage.test.tsx:518<br>client/src/pages/TaskDetailPage.test.tsx:194 (no claim) |
| 31 | FR-01.04 | 299 | P | client/src/components/external/BubbleTranscript/PrLinkCard.test.tsx:51 (no claim)<br>server/src/external/pr-status/routes.test.ts:8 (no claim) |
| 32 | FR-01.04 | 300 | B | client/e2e/flows/smartviewer-document-render.spec.ts:54 (no claim) (not in CI)<br>client/src/components/external/SmartViewer/DocumentMarkdown.test.tsx:20 (no claim)<br>client/src/components/external/SmartViewer/DocumentMarkdown.test.tsx:159 (no claim) |
| 33 | FR-01.04 | 301 | B | server/src/external/media-route.test.ts:175 (no claim)<br>client/e2e/flows/70-j-media-route.spec.ts:56 (no claim) (not in CI)<br>client/e2e/flows/70-j-media-route.spec.ts:41 (no claim) (not in CI)<br>client/src/components/external/SmartViewer/VideoRenderer.test.tsx:14 (no claim) |
| 34 | FR-01.04 | 302 | P | client/src/components/external/SmartViewer/HtmlRenderer.test.tsx:40 (no claim)<br>client/e2e/flows/smartviewer-html-render.spec.ts:23 (no claim) (not in CI) |
| 35 | FR-01.04 | 303 | B | server/src/external/session-file/routes.assets.test.ts:78 (no claim)<br>server/src/external/session-file/routes.assets.test.ts:90 (no claim)<br>client/e2e/flows/smartviewer-html-assets.spec.ts:109 (no claim) (not in CI)<br>client/e2e/flows/smartviewer-html-assets.spec.ts:94 (no claim) (not in CI) |
| 36 | FR-01.04 | 304 | B | client/src/pages/inbox/InboxProjectSection.test.tsx:254<br>client/src/pages/inbox/InboxProjectSection.test.tsx:239<br>client/e2e/flows/inbox-triage-look.spec.ts:212 (not in CI) |
| 37 | FR-01.05 | 307 | P | client/e2e/flows/97-diagnostics-real-cli-probe.spec.ts:38 (not in CI)<br>server/src/routes/diagnostics.cli-context.test.ts:66 |
| 38 | FR-01.05 | 308 | B | server/src/routes/diagnostics.plugin-version.test.ts:53<br>client/e2e/flows/98-diagnostics-versions.spec.ts:47 (no claim) (not in CI) |
| 39 | FR-01.06 | 311 | B | server/src/routes/settings.test.ts:140<br>server/src/routes/settings.test.ts:149 |
| 40 | FR-01.05 | 314 | B | server/src/index.test.ts:20 (no claim) |
| 41 | FR-01.01 | 317 | B | client/e2e/flows/84-v0.8.8-newplain-resume-fresh-launch.spec.ts:78 (no claim) (not in CI)<br>server/src/core/sdk-sessions-store.test.ts:41 (no claim) |
| 42 | FR-01.01 | 318 | B | server/src/external/routes.test.ts:607 (no claim)<br>server/src/external/routes.lead-fields-tag-filter-create.test.ts:42 |
| 43 | FR-01.01 | 319 | P | server/src/external/routes.lead-fields-tag-filter-create.test.ts:65 |
| 44 | FR-01.01 | 320 | B | server/src/external/routes.lead-fields-tag-filter-list.test.ts:53<br>server/src/external/routes.lead-fields-tag-filter-list.test.ts:31 |
| 45 | FR-01.01 | 321 | B | server/src/core/sdk-sessions-store.test.ts:537 (no claim) |
| 46 | FR-01.01 | 322 | B | server/src/external/routes.edit-fields.test.ts:62 (no claim)<br>server/src/external/routes.edit-fields.test.ts:47 (no claim) |
| 47 | FR-01.01 | 323 | P | server/src/external/routes.description-length-cap.test.ts:49 (no claim)<br>server/src/external/routes.description-length-cap.test.ts:41 (no claim) |
| 48 | FR-01.01 | 324 | B | server/src/external/tasks/__tests__/routes.create-cwd.test.ts:110<br>server/src/external/tasks/__tests__/routes.create-cwd.test.ts:148 |
| 49 | FR-01.01 | 325 | B | server/src/core/sdk-sessions-store.test.ts:33 (no claim) |
| 50 | FR-01.01 | 326 | B | server/src/core/sdk-sessions-store.test.ts:50 (no claim) |
| 51 | FR-01.01 | 327 | B | server/src/core/sdk-sessions-store.test.ts:108 (no claim) |
| 52 | FR-01.01 | 330 | B | server/src/external/routes.test.ts:204 (no claim) |
| 53 | FR-01.01 | 331 | B | server/src/external/routes.edit-fields.test.ts:109 (no claim)<br>client/e2e/flows/edit-task-dialog.spec.ts:25 (no claim) (not in CI)<br>client/src/components/external/EditTaskModal.test.tsx:107 (no claim) |
| 54 | FR-01.01 | 332 | B | server/src/test/task-editability-mirror.test.ts:118 (no claim)<br>client/src/components/external/EditTaskModal.test.tsx:161 (no claim) |
| 55 | FR-01.01 | 333 | B | client/src/components/external/EditTaskModal.test.tsx:184 (no claim)<br>client/src/components/external/EditTaskModal.test.tsx:190 (no claim)<br>server/src/external/routes.description-length-cap.test.ts:80 (no claim) |
| 56 | FR-01.01 | 334 | B | server/src/external/routes.lead-fields-tag-filter-patch.test.ts:109<br>server/src/external/routes.lead-fields-tag-filter-patch.test.ts:126 |
| 57 | FR-01.01 | 335 | B | server/src/core/sdk-sessions-store.test.ts:62 (no claim) |
| 58 | FR-01.01 | 336 | B | server/src/core/sdk-sessions-store.test.ts:74 (no claim) |
| 59 | FR-01.01 | 337 | B | server/src/core/sdk-sessions-store.test.ts:135 (no claim) |
| 60 | FR-01.10 | 340 | B | server/src/core/launcher.test.ts:385 (no claim) |
| 61 | FR-01.10 | 342 | B | client/e2e/flows/C5-embedded-terminal-split-smoke.spec.ts:100 (no claim) (not in CI)<br>client/src/components/external/TaskDetailHeader.test.tsx:199 (no claim) |
| 62 | FR-01.10 | 343 | N | - |
| 63 | FR-01.10 | 344 | N | - |
| 64 | FR-01.10 | 345 | B | client/src/components/external/TaskDetailHeader/ResumeCTA.test.tsx:109 (no claim)<br>server/src/external/routes.launch-newplain-resume.test.ts:142 (no claim) |
| 65 | FR-01.10 | 346 | P | client/e2e/flows/97-terminal-preview-banner-height-cap.spec.ts (no claim) (not in CI) |
| 66 | FR-01.10 | 347 | B | server/src/external/launch/claim-holder-launch.test.ts:220 (no claim)<br>server/src/external/launch/claim-holder-launch.test.ts:103 (no claim) |
| 67 | FR-01.10 | 348 | B | server/src/core/launcher.test.ts:9 (no claim) |
| 68 | FR-01.10 | 349 | B | server/src/core/launcher.test.ts:23 (no claim) |
| 69 | FR-01.10 | 350 | B | server/src/core/launcher.test.ts:28 (no claim) |
| 70 | FR-01.10 | 351 | B | server/src/core/launcher.test.ts:33 (no claim) |
| 71 | FR-01.10 | 352 | B | server/src/external/assistant-start/start-route.test.ts:150 |
| 72 | FR-01.10 | 358 | B | server/src/external/assistant-start/liveness.get.test.ts:63<br>server/src/external/assistant-start/wiring.test.ts:74 |
| 73 | FR-01.10 | 364 | B | server/src/external/assistant-start/launch-spec-check.test.ts:71<br>server/src/external/assistant-start/launch-spec-check.test.ts:37<br>server/src/external/assistant-start/start-route.test.ts:120 |
| 74 | FR-01.10 | 370 | B | server/src/external/assistant-start/assistant-task.test.ts:72<br>server/src/external/assistant-start/assistant-task.test.ts:80 |
| 75 | FR-01.10 | 375 | B | server/src/external/assistant-start/claude-launch.test.ts:32<br>server/src/external/assistant-start/start-route.test.ts:150<br>server/src/external/assistant-start/claude-launch.test.ts:92 |
| 76 | FR-01.10 | 385 | B | server/src/terminal/pty-manager.assistant-session.test.ts:168<br>server/src/terminal/pty-manager.assistant-session.test.ts:177 |
| 77 | FR-01.10 | 390 | B | server/src/terminal/pty-manager.assistant-session.test.ts:168 |
| 78 | FR-01.10 | 394 | B | server/src/terminal/pty-manager.assistant-session.test.ts:177 |
| 79 | FR-01.10 | 398 | B | server/src/external/assistant-start/start-once.test.ts:228<br>server/src/external/assistant-start/start-once.test.ts:51 |
| 80 | FR-01.10 | 403 | B | client/e2e/flows/assistant-session-interrupted.spec.ts:66 (not in CI)<br>server/src/external/assistant-start/start-once.test.ts:107<br>client/src/pages/inbox/inboxRowModel.assistant-session.test.ts:27 |
| 81 | FR-01.10 | 410 | B | server/src/external/assistant-start/liveness.test.ts:18<br>server/src/external/assistant-start/liveness.test.ts:41 |
| 82 | FR-01.10 | 415 | B | server/src/terminal/pty-manager.assistant-session.test.ts:51<br>client/src/pages/inbox/inboxRowModel.assistant-session.test.ts:47 |
| 83 | FR-01.10 | 420 | B | server/src/external/assistant-start/assistant-task-ownership.test.ts:94<br>server/src/external/assistant-start/assistant-task-ownership.test.ts:102 |
| 84 | FR-01.10 | 424 | B | server/src/external/assistant-answer/answer-route.test.ts:126<br>server/src/external/assistant-answer/answer-route.test.ts:46 |
| 85 | FR-01.10 | 430 | B | server/src/external/assistant-answer/answer-route.test.ts:179<br>server/src/external/assistant-answer/answer-route.test.ts:214<br>server/src/external/assistant-answer/answer-parts.test.ts:96 |
| 86 | FR-01.10 | 436 | B | server/src/external/assistant-answer/answer-parts.test.ts:139<br>server/src/external/assistant-answer/answer-route.test.ts:287<br>client/e2e/flows/assistant-answer-mission-line.spec.ts:54 (not in CI) |
| 87 | FR-01.10 | 443 | B | server/src/core/launcher.test.ts:65 (no claim)<br>server/src/external/tasks/__tests__/fork.codextender.test.ts:65 (no claim) |
| 88 | FR-01.10 | 444 | B | server/src/core/launcher.test.ts:39 (no claim) |
| 89 | FR-01.10 | 445 | B | server/src/core/launcher.test.ts:46 (no claim) |
| 90 | FR-01.10 | 446 | B | server/src/core/launcher.test.ts:53 (no claim) |
| 91 | FR-01.10 | 447 | B | server/src/core/launcher.test.ts:65 (no claim) |
| 92 | FR-01.10 | 448 | B | server/src/core/launcher.test.ts:78 (no claim) |
| 93 | FR-01.02 | 451 | B | server/src/external/__tests__/api-contract-sweep.test.ts:230 (no claim) |
| 94 | FR-01.02 | 452 | B | client/e2e/flows/83-v0.8.7-scrollback-hygiene.spec.ts:133 (no claim) (not in CI)<br>server/src/external/routes.transcript-newplain-active-stays.test.ts:169 (no claim) |
| 95 | FR-01.02 | 453 | B | server/src/core/session-watcher.test.ts:29 (no claim) |
| 96 | FR-01.02 | 454 | B | server/src/core/session-watcher.test.ts:107 (no claim) |
| 97 | FR-01.02 | 455 | B | server/src/core/session-watcher.test.ts:113 (no claim) |
| 98 | FR-01.02 | 456 | B | server/src/core/session-watcher.test.ts:125 (no claim) |
| 99 | FR-01.02 | 457 | B | server/src/core/session-watcher.test.ts:136 (no claim) |
| 100 | FR-01.04 | 460 | B | server/src/core/inbox-derive.test.ts:89 |
| 101 | FR-01.04 | 461 | B | server/src/core/inbox-derive.test.ts:124 |
| 102 | FR-01.04 | 462 | B | server/src/terminal/headless-mirror.visible-text.test.ts:45 (no claim)<br>client/src/pages/InboxPage.test.tsx:568 |
| 103 | FR-01.04 | 465 | N | - |
| 104 | FR-01.01 | 468 | B | server/src/external/tasks/__tests__/routes.test.ts:203 (no claim) |
| 105 | FR-01.16 | 471 | B | server/src/core/project-actions-loader.test.ts:52<br>server/src/external/actions-routes.test.ts:145 (no claim) |
| 106 | FR-01.16 | 472 | B | client/src/components/external/NewIssueModal/NewIterateModal.test.tsx:47 (no claim)<br>client/e2e/flows/model-tier-defaults.spec.ts:48 (no claim) (not in CI)<br>client/src/components/external/NewIssueModal/payload-launch.test.tsx:109 (no claim) |
| 107 | FR-01.16 | 473 | P | client/src/components/external/NewIssueModal/NewIterateModal.codex-model.test.tsx:40 (no claim)<br>client/src/components/external/NewIssueModal/NewIterateModal.codex-model.test.tsx:50 (no claim) |
| 108 | FR-01.16 | 474 | B | server/src/core/codex-models-probe.test.ts:31<br>server/src/routes/codex-models.test.ts:101<br>client/e2e/flows/model-tier-defaults.spec.ts:188 (no claim) (not in CI) |
| 109 | FR-01.16 | 475 | P | server/src/external/actions-schema-validation.test.ts:136 (no claim) |
| 110 | FR-01.16 | 476 | B | client/src/components/external/NewIssueModal/NewTaskModal.test.tsx:88 (no claim) |
| 111 | FR-01.17 | 479 | B | server/src/core/preview-session-manager.validation.test.ts:157 |
| 112 | FR-01.17 | 480 | B | server/src/core/preview-session-manager.test.ts:57 |
| 113 | FR-01.17 | 481 | B | server/src/core/preview-session-manager.test.ts:65 |
| 114 | FR-01.17 | 482 | B | server/src/core/preview-session-manager.test.ts:117 |
| 115 | FR-01.17 | 483 | B | server/src/core/preview-session-manager.test.ts:146 |
| 116 | FR-01.17 | 484 | B | server/src/core/preview-session-manager.test.ts:171 |
| 117 | FR-01.17 | 485 | B | server/src/core/preview-session-manager.test.ts:202 |
| 118 | FR-01.01 | 488 | B | server/src/external/run-config-route.test.ts:147 (no claim)<br>server/src/core/run-config-reader.transient.test.ts:39 (no claim) |
| 119 | FR-01.01 | 489 | B | server/src/core/run-config-reader.test.ts:61 (no claim) |
| 120 | FR-01.01 | 490 | B | server/src/core/run-config-reader.test.ts:67 (no claim) |
| 121 | FR-01.01 | 491 | B | server/src/core/run-config-reader.test.ts:79 (no claim)<br>server/src/core/run-config-reader.test.ts:85 (no claim) |
| 122 | FR-01.01 | 492 | B | server/src/core/run-config-reader.test.ts:97 (no claim) |
| 123 | FR-01.01 | 493 | B | server/src/core/run-config-reader.test.ts:107 (no claim) |
| 124 | FR-01.02 | 496 | B | server/src/external/tree-route.test.ts:204 (no claim)<br>server/src/external/tree-route.test.ts:146 (no claim)<br>client/src/components/external/FolderTree.test.tsx:137 |
| 125 | FR-01.02 | 497 | B | server/src/core/path-guard.test.ts:33 (no claim) |
| 126 | FR-01.02 | 498 | B | server/src/core/path-guard.test.ts:58 (no claim) |
| 127 | FR-01.02 | 499 | B | server/src/core/path-guard.test.ts:64 (no claim) |
| 128 | FR-01.02 | 500 | B | server/src/core/path-guard.test.ts:70 (no claim) |
| 129 | FR-01.02 | 501 | B | server/src/core/path-guard.test.ts:76 (no claim) |
| 130 | FR-01.02 | 502 | B | server/src/core/path-guard.test.ts:82 (no claim) |
| 131 | FR-01.02 | 505 | P | server/src/core/path-guard.test.ts:168 (no claim)<br>server/src/external/file-route.test.ts:150 (no claim) |
| 132 | FR-01.16 | 508 | B | server/src/external/actions-routes.test.ts:340 (no claim)<br>server/src/test/central-data-default.test.ts:134 (no claim) |
| 133 | FR-01.05 | 511 | P | server/src/routes/diagnostics.cli-context.test.ts:66 |
| 134 | FR-01.03 | 514 | B | server/src/routes/profiles.test.ts:24 |
| 135 | FR-01.03 | 517 | B | server/src/routes/projects.test.ts:70 (no claim) |
| 136 | FR-01.03 | 518 | B | server/src/routes/projects.test.ts:213<br>server/src/test/central-data-default.test.ts:103 |
| 137 | FR-01.03 | 519 | B | server/src/routes/projects.test.ts:243 |
| 138 | FR-01.03 | 520 | B | server/src/routes/projects.test.ts |
| 139 | FR-01.03 | 523 | P | server/src/core/project-manager.layout.test.ts:116 |
| 140 | FR-01.03 | 524 | B | server/src/core/cascade-delete-project-tasks.test.ts:54<br>server/src/core/project-delete-unassigned.integration.test.ts:138 (no claim)<br>client/e2e/flows/project-delete-cascade.spec.ts:35 (not in CI) |
| 141 | FR-01.03 | 525 | B | server/src/routes/projects.test.ts:158 (no claim) |
| 142 | FR-01.06 | 528 | B | server/src/routes/settings.test.ts:71<br>server/src/routes/settings.test.ts:158 |
| 143 | FR-01.28 | 538 | B | client/e2e/flows/mobile-work-mode.spec.ts:38 (no claim) (not in CI) |
| 144 | FR-01.28 | 539 | B | client/src/components/terminal/TerminalKeyBar.test.tsx:136 (no claim)<br>client/src/components/terminal/TerminalKeyBar.test.tsx:52 (no claim) |
| 145 | FR-01.28 | 540 | B | client/e2e/flows/73-embedded-terminal.spec.ts:85 (no claim) (not in CI) |
| 146 | FR-01.28 | 541 | B | client/e2e/flows/104-terminal-reader-scroll-copy.spec.ts:49 (no claim)<br>server/src/terminal/pty-manager.test.ts:366 |
| 147 | FR-01.28 | 542 | B | server/src/terminal/ws-upgrade-handler.parse.test.ts:184 (no claim)<br>client/e2e/flows/104-terminal-reader-scroll-copy.spec.ts:49 (no claim) |
| 148 | FR-01.28 | 543 | B | server/src/terminal/pty-manager.test.ts:185 |
| 149 | FR-01.28 | 544 | P | server/src/terminal/pty-manager.test.ts:366 |
| 150 | FR-01.28 | 545 | B | server/src/terminal/pty-manager.test.ts:122<br>client/src/test/a18-terminal-fences.test.ts:136 (no claim)<br>server/src/terminal/pty-manager.create-gate.test.ts:58 (no claim) |
| 151 | FR-01.28 | 546 | B | server/src/terminal/scrollback-store.test.ts:186<br>server/src/terminal/scrollback-store.test.ts:116 |
| 152 | FR-01.28 | 547 | B | server/src/terminal/scrollback-store.test.ts:422<br>server/src/terminal/scrollback-store.test.ts:402 |
| 153 | FR-01.28 | 548 | P | client/e2e/flows/v0-9-5-replay-snapshot-envelope.spec.ts (no claim) (not in CI) |
| 154 | FR-01.28 | 549 | B | server/src/terminal/pty-scrollback-integration.test.ts:153 (no claim) |
| 155 | FR-01.28 | 550 | B | client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:135 (no claim) (not in CI)<br>server/src/terminal/pty-manager.test.ts:459 |
| 156 | FR-01.28 | 551 | B | client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:239 (no claim) (not in CI)<br>server/src/terminal/scrollback-store.test.ts:268 |
| 157 | FR-01.28 | 552 | B | server/src/terminal/scrollback-store.test.ts:544<br>server/src/terminal/scrollback-store.test.ts:566<br>server/src/terminal/scrollback-store-sweep-grouping.test.ts:72 (no claim) |
| 158 | FR-01.28 | 553 | B | server/src/terminal/scrollback-store.test.ts:627 |
| 159 | FR-01.28 | 554 | B | server/src/terminal/scrollback-store.test.ts:604 |
| 160 | FR-01.28 | 555 | P | client/e2e/flows/117-task-detail-app.spec.ts:233 (no claim) (not in CI) |
| 161 | FR-01.28 | 556 | B | client/e2e/flows/79-v0.8.2-polish-smoke.spec.ts:174 (no claim) (not in CI)<br>client/e2e/flows/v0-9-5-replay-snapshot-envelope.spec.ts:482 (no claim) (not in CI) |
| 162 | FR-01.28 | 557 | B | client/e2e/flows/79-v0.8.2-polish-smoke.spec.ts:212 (no claim) (not in CI) |
| 163 | FR-01.28 | 558 | P | client/e2e/flows/79-v0.8.2-polish-smoke.spec.ts:255 (no claim) (not in CI) |
| 164 | FR-01.28 | 559 | B | client/src/components/external/TaskDetailHeader/HeaderMenu.test.tsx:261 (no claim)<br>client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:167 (no claim) (not in CI) |
| 165 | FR-01.28 | 560 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:732 (no claim) |
| 166 | FR-01.28 | 561 | B | client/e2e/flows/81-v0.8.5-terminal-fixes-smoke.spec.ts:157 (no claim) (not in CI) |
| 167 | FR-01.28 | 562 | B | client/src/components/external/TaskDetailHeader.test.tsx:107 (no claim) |
| 168 | FR-01.28 | 563 | B | client/e2e/flows/81-v0.8.5-terminal-fixes-smoke.spec.ts:116 (no claim) (not in CI) |
| 169 | FR-01.28 | 564 | N | - |
| 170 | FR-01.28 | 565 | B | server/src/terminal/pty-manager.shell-stopped-marker.test.ts:161 (no claim) |
| 171 | FR-01.28 | 569 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:645 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:685 (no claim) |
| 172 | FR-01.28 | 570 | B | client/src/components/terminal/useTerminalResize.test.ts:93 (no claim)<br>client/src/components/terminal/xtermAddons.test.ts:221 (no claim) |
| 173 | FR-01.28 | 571 | B | server/src/external/routes.transcript-newplain-active-stays.test.ts:169 (no claim)<br>client/e2e/flows/v0-9-3-resume-state-machine.spec.ts:135 (no claim) (not in CI) |
| 174 | FR-01.28 | 573 | B | client/src/components/terminal/terminal-clipboard.test.ts:33<br>client/src/components/terminal/terminal-clipboard.test.ts:39<br>client/e2e/flows/terminal-copy-paste.spec.ts:154 (no claim) (not in CI) |
| 175 | FR-01.28 | 574 | B | client/src/components/terminal/terminal-clipboard-handler.test.ts:202<br>client/src/components/terminal/terminal-clipboard-handler.test.ts:192<br>client/src/components/terminal/terminal-clipboard.test.ts:89 |
| 176 | FR-01.28 | 575 | B | client/src/components/terminal/xtermAddons.test.ts:120 (no claim)<br>client/src/components/terminal/xtermAddons.test.ts:124 (no claim) |
| 177 | FR-01.28 | 580 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:1699 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:1674 (no claim) |
| 178 | FR-01.28 | 581 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:1716 (no claim)<br>client/e2e/flows/88-terminal-tab-autofocus.spec.ts:118 (no claim) (not in CI) |
| 179 | FR-01.28 | 582 | B | client/src/components/terminal/scroll-repaint.test.ts:154 (no claim)<br>client/src/components/terminal/scroll-repaint.atlas-heal.test.ts:83 (no claim) |
| 180 | FR-01.28 | 583 | B | client/src/components/terminal/terminal-clipboard.test.ts:89<br>client/src/components/terminal/terminal-clipboard.test.ts:45 |
| 181 | FR-01.28 | 584 | P | client/src/components/terminal/EmbeddedTerminal.test.tsx:426 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:601 (no claim) |
| 182 | FR-01.28 | 585 | P | client/e2e/flows/terminal-copy-paste.spec.ts:86 (no claim) (not in CI) |
| 183 | FR-01.28 | 586 | B | server/src/terminal/pty-manager.test.ts:106<br>server/src/terminal/pty-manager.test.ts:122 |
| 184 | FR-01.28 | 587 | B | server/src/terminal/pty-manager.test.ts:385 |
| 185 | FR-01.28 | 588 | B | server/src/terminal/pty-manager.test.ts:486 |
| 186 | FR-01.28 | 589 | B | server/src/terminal/pty-manager.test.ts:538 |
| 187 | FR-01.28 | 590 | B | client/e2e/flows/73-embedded-terminal.spec.ts:85 (no claim) (not in CI) |
| 188 | FR-01.28 | 591 | B | server/src/terminal/scrollback-store.test.ts:627<br>server/src/terminal/scrollback-store.test.ts:465 |
| 189 | FR-01.28 | 592 | P | client/e2e/flows/85-v0.8.9-replay-pushdown-to-scrollback.spec.ts:117 (no claim) (not in CI) |
| 190 | FR-01.28 | 593 | B | server/src/terminal/scrollback-store.test.ts:566<br>server/src/terminal/scrollback-store.test.ts:554 |
| 191 | FR-01.28 | 594 | P | client/e2e/flows/74-auto-launch-disk-persistence.spec.ts:167 (no claim) (not in CI)<br>server/src/terminal/pty-scrollback-integration.test.ts:153 (no claim)<br>client/e2e/flows/terminal-byte-path-guard.spec.ts:70 (no claim) |
| 192 | FR-01.28 | 595 | B | client/e2e/flows/106-terminal-file-links.spec.ts:156 (not in CI)<br>client/e2e/flows/106-terminal-file-links.spec.ts:230 (not in CI)<br>client/src/components/terminal/terminalLinkMatch.test.ts:20 |
| 193 | FR-01.28 | 596 | P | client/src/components/terminal/useTerminalFileLinks.test.tsx:33 |
| 194 | FR-01.28 | 597 | B | client/e2e/flows/106-terminal-file-links.spec.ts:148 (not in CI)<br>client/src/components/terminal/terminalFileLinkProvider.test.ts:133 |
| 195 | FR-01.28 | 598 | B | client/src/components/terminal/terminalFileLinkProvider.test.ts:89<br>client/src/components/terminal/terminalFileLinkProvider.test.ts:49 |
| 196 | FR-01.28 | 599 | B | client/e2e/flows/106-terminal-file-links.spec.ts:230 (not in CI)<br>client/e2e/flows/106-terminal-file-links.spec.ts:212 (not in CI) |
| 197 | FR-01.28 | 600 | N | - |
| 198 | FR-01.28 | 601 | B | server/src/test/ws-cve-floor.test.ts:60<br>bootstrapper/test/ws-cve-floor.test.mjs:42 |
| 199 | FR-01.29 | 604 | B | client/e2e/flows/73-embedded-terminal.spec.ts:135 (no claim) (not in CI)<br>server/src/terminal/image-paste.test.ts:45 |
| 200 | FR-01.29 | 605 | B | client/e2e/flows/73-embedded-terminal.spec.ts:176 (no claim) (not in CI)<br>server/src/terminal/image-paste.test.ts:87 |
| 201 | FR-01.29 | 606 | P | server/src/terminal/image-paste.test.ts:56 |
| 202 | FR-01.29 | 607 | B | server/src/terminal/image-paste.test.ts:227<br>server/src/terminal/image-paste.test.ts:154 |
| 203 | FR-01.29 | 608 | P | server/src/terminal/image-paste.test.ts:227<br>server/src/terminal/image-paste.test.ts:209 |
| 204 | FR-01.29 | 609 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:446 (no claim)<br>client/e2e/flows/73-embedded-terminal.spec.ts:334 (no claim) (not in CI) |
| 205 | FR-01.29 | 610 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:475 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:509 (no claim) |
| 206 | FR-01.29 | 611 | B | client/src/components/terminal/terminal-clipboard-handler.test.ts:88 (no claim)<br>client/e2e/flows/terminal-copy-paste.spec.ts:132 (no claim) (not in CI) |
| 207 | FR-01.29 | 612 | N | - |
| 208 | FR-01.29 | 613 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:426 (no claim)<br>client/e2e/flows/terminal-copy-paste.spec.ts:86 (no claim) (not in CI) |
| 209 | FR-01.29 | 614 | B | server/src/terminal/image-paste.test.ts:45<br>server/src/terminal/image-paste.test.ts:56 |
| 210 | FR-01.29 | 615 | B | server/src/terminal/image-paste.test.ts:105 |
| 211 | FR-01.29 | 616 | B | server/src/terminal/image-paste.test.ts:144<br>server/src/terminal/image-paste.test.ts:154 |
| 212 | FR-01.29 | 617 | B | server/src/terminal/image-paste.test.ts:219 |
| 213 | FR-01.29 | 618 | B | client/src/components/terminal/EmbeddedTerminal.test.tsx:446 (no claim)<br>client/src/components/terminal/EmbeddedTerminal.test.tsx:426 (no claim) |
| 214 | FR-01.29 | 619 | B | client/src/pages/TaskDetailPage.test.tsx:212 (no claim) |
| 215 | FR-01.30 | 622 | B | client/e2e/flows/triage-redesign.spec.ts:89 (not in CI)<br>client/src/lib/triageGrouping.test.ts:36 |
| 216 | FR-01.30 | 623 | B | client/e2e/flows/triage-polish-r3.spec.ts:131 (not in CI) |
| 217 | FR-01.30 | 624 | P | client/src/components/triage/PromoteModal.test.tsx:83 |
| 218 | FR-01.30 | 625 | B | server/src/routes/triage-cli-routes.test.ts:136 |
| 219 | FR-01.30 | 626 | P | server/src/routes/triage-cli-routes.test.ts:136<br>server/src/routes/triage-cli-routes.test.ts:190 |
| 220 | FR-01.30 | 627 | B | client/src/components/triage/TriageItemRow.test.tsx:226<br>client/src/components/triage/TriageItemRow.test.tsx:212 |
| 221 | FR-01.30 | 628 | N | - |
| 222 | FR-01.30 | 629 | N | - |
| 223 | FR-01.30 | 630 | B | client/e2e/flows/triage-tab.spec.ts:32 (not in CI) |
| 224 | FR-01.30 | 631 | N | - |
| 225 | FR-01.30 | 632 | B | server/src/routes/triage.promote-description-cap.test.ts:41 (no claim)<br>server/src/routes/triage.promote-description-cap.test.ts:91 (no claim) |
| 226 | FR-01.30 | 633 | N | - |
| 227 | FR-01.30 | 635 | B | server/src/core/triage-lock.test.ts:23 (no claim) |
| 228 | FR-01.30 | 636 | B | server/src/routes/triage-cli-routes.test.ts:136 |
| 229 | FR-01.30 | 639 | B | client/src/components/triage/TriageDetailModal.test.tsx:268<br>client/src/components/triage/TriageDetailModal.test.tsx:280 |
| 230 | FR-01.30 | 640 | B | client/src/components/triage/TriageDetailModal.test.tsx:185<br>client/src/components/triage/fixNowIntent.test.ts:89<br>client/src/components/triage/fixNowIntent.test.ts:114 |
| 231 | FR-01.30 | 641 | B | client/src/components/triage/TriageDetailModal.test.tsx:236 |
| 232 | FR-01.30 | 642 | B | server/src/routes/triage.outbox-union.test.ts:36 (no claim)<br>server/src/core/triage-store.union.test.ts:140 (no claim) |
| 233 | FR-01.30 | 643 | S | - |
| 234 | FR-01.30 | 644 | B | server/src/routes/triage.outbox-union.test.ts:114 (no claim)<br>client/src/components/triage/PendingDelivery.test.tsx:100 |
| 235 | FR-01.30 | 645 | B | client/e2e/flows/triage-record-boundary-recovery.spec.ts:66 (not in CI)<br>server/src/routes/triage.recovery-api.test.ts:57 (no claim) |
| 236 | FR-01.30 | 646 | S | - |
| 237 | FR-01.30 | 647 | B | server/src/core/triage-store.recovery.test.ts:238 (no claim) |
| 238 | FR-01.30 | 648 | B | server/src/core/triage-defer.test.ts:134 (no claim)<br>server/src/core/triage-defer.test.ts:144 (no claim)<br>server/src/core/triage-store.test.ts:153 |
| 239 | FR-01.30 | 649 | B | client/e2e/flows/triage-deferred-envelope.spec.ts:151 (not in CI) |
| 240 | FR-01.30 | 650 | B | server/src/routes/triage.revisit.test.ts:108 (no claim)<br>client/e2e/flows/triage-deferred-envelope.spec.ts:76 (not in CI) |
| 241 | FR-01.30 | 651 | B | client/e2e/flows/triage-redesign.spec.ts:89 (not in CI)<br>client/src/lib/triageFilterSort.test.ts:67 |
| 242 | FR-01.30 | 652 | B | client/e2e/flows/triage-redesign.spec.ts:89 (not in CI) |
| 243 | FR-01.30 | 653 | B | client/src/lib/triageViewStorage.test.ts:19<br>client/e2e/flows/triage-redesign.spec.ts:89 (not in CI) |
| 244 | FR-01.30 | 654 | B | client/src/components/external/ProjectFilterDropdown.test.tsx:72<br>client/e2e/flows/triage-project-filter-independent.spec.ts:30 (not in CI) |
| 245 | FR-01.30 | 655 | B | client/src/components/triage/TriageItemRow.test.tsx:252<br>client/e2e/flows/triage-redesign.spec.ts:145 (not in CI) |
| 246 | FR-01.30 | 656 | B | client/e2e/flows/triage-redesign.spec.ts:128 (not in CI)<br>client/src/components/triage/TriageDetailMeta.test.tsx:76 |
| 247 | FR-01.30 | 657 | B | client/src/lib/triageHelpText.test.ts:73 |
| 248 | FR-01.30 | 658 | B | client/src/components/triage/TriageItemRow.fixnow.test.tsx:96<br>client/e2e/flows/triage-fixnow-task.spec.ts:78 (not in CI) |
| 249 | FR-01.30 | 659 | B | client/src/pages/TriagePage.test.tsx:266<br>client/e2e/flows/triage-fixnow-task.spec.ts:78 (not in CI) |
| 250 | FR-01.30 | 660 | B | client/e2e/flows/triage-fixnow-task.spec.ts:128 (not in CI)<br>client/src/components/triage/TriageItemRow.fixnow.test.tsx:116 |
| 251 | FR-01.30 | 661 | B | client/e2e/flows/triage-polish-r3.spec.ts:153 (not in CI)<br>client/src/lib/triageHelpDoc.test.ts |
| 252 | FR-01.30 | 662 | B | client/src/components/external/ProjectFilterDropdown.test.tsx:63<br>client/e2e/flows/triage-polish-r3.spec.ts:94 (not in CI) |
| 253 | FR-01.30 | 663 | B | client/e2e/flows/triage-project-filter-independent.spec.ts:30 (not in CI)<br>client/src/components/external/ProjectFilterDropdown.test.tsx:72 |
| 254 | FR-01.30 | 664 | B | client/e2e/flows/triage-polish-r3.spec.ts:94 (not in CI) |
| 255 | FR-01.30 | 665 | B | client/src/components/triage/TriageDetailHeader.test.tsx:52 |
| 256 | FR-01.30 | 666 | B | client/e2e/flows/triage-polish-r3.spec.ts:131 (not in CI)<br>client/src/components/triage/TriageDetailMeta.test.tsx:52 |
| 257 | FR-01.30 | 667 | O | - |
| 258 | FR-01.30 | 668 | B | client/src/components/triage/TriagePills.test.tsx:37<br>client/src/lib/triageHelpText.test.ts:63 |
| 259 | FR-01.30 | 669 | N | - |
| 260 | FR-01.30 | 670 | B | client/src/lib/triageFilterSort.test.ts:81<br>client/src/pages/TriagePage.test.tsx:241 |
| 261 | FR-01.30 | 671 | B | server/src/core/triage-store.union.test.ts:190 (no claim)<br>client/e2e/flows/triage-amend.spec.ts:78 (not in CI) |
| 262 | FR-01.30 | 672 | B | client/src/components/triage/TriageDetailModal.amend.test.tsx:126<br>client/src/components/triage/TriageDetailModal.amend.test.tsx:105 |
| 263 | FR-01.30 | 673 | B | client/src/components/triage/TriageDetailModal.amend.test.tsx:157<br>client/src/components/triage/TriageDetailModal.amend.test.tsx:164<br>server/src/core/triage-board-read.test.ts:45 (no claim) |
| 264 | FR-01.30 | 674 | B | server/src/core/triage-store.test.ts:59 |
| 265 | FR-01.30 | 675 | B | server/src/core/jsonl-records.test.ts:109 (no claim)<br>server/src/core/jsonl-records.test.ts:101 (no claim) |
| 266 | FR-01.30 | 676 | N | - |
| 267 | FR-01.30 | 677 | B | server/src/core/triage-store.recovery.test.ts:169 (no claim) |
| 268 | FR-01.30 | 678 | B | server/src/routes/triage.recovery-api.test.ts:95 (no claim)<br>server/src/routes/triage.recovery-api.test.ts:77 (no claim) |
| 269 | FR-01.30 | 679 | B | server/src/routes/triage.outbox-union.test.ts:36 (no claim)<br>server/src/core/triage-store.union.test.ts:169 (no claim) |
| 270 | FR-01.30 | 680 | B | server/src/core/triage-enrich.test.ts:88 (no claim)<br>client/e2e/flows/triage-pending-delivery.spec.ts:56 (not in CI) |
| 271 | FR-01.30 | 681 | B | server/src/core/triage-store.test.ts:153 |
| 272 | FR-01.30 | 682 | B | server/src/routes/triage-cli-routes.test.ts:136 |
| 273 | FR-01.30 | 683 | B | server/src/routes/triage-cli-routes.test.ts:49<br>server/src/routes/triage-cli-routes.test.ts:30 |
| 274 | FR-01.30 | 684 | B | server/src/routes/triage.outbox-union.test.ts:66 (no claim) |
| 275 | FR-01.30 | 685 | B | server/src/core/sdk-sessions-store.findByPromoted.test.ts:47 (no claim) |
| 276 | FR-01.30 | 686 | B | client/src/pages/TriagePage.test.tsx:149<br>client/e2e/flows/triage-tab.spec.ts:32 (not in CI) |
| 277 | FR-01.30 | 687 | B | client/src/components/triage/PromoteModal.test.tsx:83<br>client/src/components/triage/PromoteModal.test.tsx:165 |
| 278 | FR-01.30 | 688 | B | client/src/components/sidebar/TriageBadge.test.tsx:21 (no claim)<br>client/src/components/sidebar/TriageBadge.test.tsx:6 (no claim) |
| 279 | FR-01.30 | 689 | N | - |
| 280 | FR-01.30 | 690 | B | client/src/components/triage/PromoteModal.test.tsx:181<br>client/src/components/triage/TriageDetailModal.test.tsx:119 |
| 281 | FR-01.30 | 691 | P | client/e2e/flows/triage-restyle.spec.ts:98 (not in CI)<br>client/e2e/flows/triage-restyle.spec.ts:118 (not in CI) |
| 282 | FR-01.30 | 692 | B | server/src/core/triage-defer.test.ts:123 (no claim)<br>server/src/core/triage-store.test.ts:153 |
| 283 | FR-01.30 | 693 | B | server/src/core/triage-contract.test.ts:52 (no claim) |
| 284 | FR-01.30 | 694 | B | server/src/routes/triage.revisit.test.ts:162 (no claim)<br>server/src/routes/triage.revisit.test.ts:108 (no claim) |
| 285 | FR-01.30 | 695 | B | client/src/pages/TriagePage.test.tsx:181<br>client/src/pages/TriagePage.test.tsx:143 |
| 286 | FR-01.30 | 696 | B | client/e2e/flows/triage-deferred-envelope.spec.ts:76 (not in CI)<br>client/e2e/flows/triage-deferred-envelope.spec.ts:151 (not in CI) |
| 287 | FR-01.30 | 697 | B | client/src/lib/triageFilterSort.test.ts:143<br>client/src/lib/triageFilterSort.test.ts:138 |
| 288 | FR-01.30 | 698 | N | - |
| 289 | FR-01.30 | 699 | B | client/src/pages/TriagePage.test.tsx:216<br>client/src/pages/TriagePage.test.tsx:241 |
| 290 | FR-01.30 | 700 | B | client/src/lib/triageFilterSort.test.ts:90<br>client/src/pages/TriagePage.test.tsx:241<br>client/src/components/triage/TriageItemRow.test.tsx:178 |
| 291 | FR-01.30 | 701 | P | client/src/pages/TriagePage.test.tsx:241<br>client/src/lib/triageBoardModel.test.ts:39 |
| 292 | FR-01.30 | 702 | B | server/src/core/triage-store.test.ts:59<br>server/src/core/triage-amend.test.ts:77 (no claim)<br>server/src/core/triage-amend.test.ts:118 (no claim) |
| 293 | FR-01.30 | 703 | N | - |
| 294 | FR-01.30 | 704 | B | server/src/core/triage-validation.test.ts:45 (no claim)<br>server/src/core/triage-validation.test.ts:52 (no claim) |
| 295 | FR-01.30 | 705 | P | server/src/types/triage-schema-sync.test.ts:66 |
| 296 | FR-01.30 | 706 | B | server/src/core/triage-board-read.test.ts:28 (no claim)<br>server/src/core/triage-board-read.test.ts:45 (no claim) |
| 297 | FR-01.30 | 707 | B | client/src/components/triage/TriageDetailModal.amend.test.tsx:164<br>client/src/components/triage/TriageDetailModal.amend.test.tsx:157<br>client/src/components/triage/TriageAmendForm.test.tsx:170 (no claim) |
| 298 | FR-01.30 | 708 | B | client/e2e/flows/triage-amend.spec.ts:78 (not in CI) |
| 299 | FR-01.30 | 709 | B | client/src/components/triage/TriageDetailModal.fileViewer.test.tsx:118 (no claim)<br>client/src/components/triage/TriageDetailModal.fileViewer.test.tsx:157 (no claim)<br>client/e2e/flows/triage-file-viewer.spec.ts:170 (no claim) (not in CI) |
| 300 | FR-01.30 | 710 | B | client/e2e/flows/triage-file-viewer.spec.ts:94 (no claim) (not in CI)<br>client/src/lib/extractFileMentions.viewable.test.ts:10 (no claim)<br>client/src/components/triage/TriageDetailModal.fileViewer.test.tsx:157 (no claim) |
| 301 | FR-01.30 | 711 | O | - |
| 302 | FR-01.30 | 712 | B | client/e2e/flows/triage-lanes-rows.spec.ts:47 (not in CI)<br>client/src/components/triage/TriageItemRow.test.tsx:93<br>client/src/components/triage/TriageItemRow.test.tsx:149 |
| 303 | FR-01.30 | 713 | O | - |
| 304 | FR-01.30 | 714 | B | client/e2e/flows/triage-lanes-rows.spec.ts:120 (not in CI) |
| 305 | FR-01.30 | 715 | B | client/src/components/triage/PendingDelivery.test.tsx:100<br>client/e2e/flows/triage-lanes-rows.spec.ts:47 (not in CI) |
| 306 | FR-01.30 | 716 | B | client/src/styles/triage-rows.css.test.ts:16<br>client/src/styles/triage-rows.css.test.ts:22<br>client/e2e/flows/triage-lanes-rows.spec.ts:47 (not in CI) |
| 307 | FR-01.30 | 717 | B | client/src/styles/triage-rows.css.test.ts:22<br>client/src/styles/triage-rows.css.test.ts:29 |
| 308 | FR-01.30 | 718 | O | - |
| 309 | FR-01.30 | 719 | B | server/src/core/triage-store.fixref.test.ts:65<br>server/src/core/triage-store.fixref.test.ts:70 |
| 310 | FR-01.31 | 723 | B | server/src/lib/resolveHonoHost.test.ts:8<br>server/src/lib/resolveHonoHost.precedence.test.ts:78 |
| 311 | FR-01.31 | 726 | B | server/src/lib/resolveHonoHost.test.ts:45<br>server/src/lib/resolveHonoHost.test.ts:55 |
| 312 | FR-01.31 | 728 | B | server/src/lib/resolveNetworkProfile.test.ts:91<br>server/src/lib/resolveNetworkProfile.test.ts:36 |
| 313 | FR-01.31 | 731 | B | server/src/test/hono-request-path-hardening.test.ts:102<br>server/src/test/hono-request-path-hardening.test.ts:82 |
| 314 | FR-01.33 | 743 | B | server/src/routes/campaigns.test.ts:103<br>server/src/routes/campaigns-readiness.test.ts:68 (no claim)<br>server/src/core/campaign-paths.test.ts:25 |
| 315 | FR-01.33 | 749 | B | server/src/routes/campaigns.worktree.test.ts:153 |
| 316 | FR-01.33 | 753 | B | server/src/routes/campaigns.events.test.ts:96<br>server/src/routes/campaigns.events.test.ts:70 |
| 317 | FR-01.33 | 767 | B | client/e2e/flows/campaign-status-filter.spec.ts:55 (not in CI)<br>client/e2e/flows/campaigns-board-lane.spec.ts:51 (not in CI) |
| 318 | FR-01.33 | 771 | B | client/src/components/external/CampaignLaneCard.test.tsx:132<br>client/src/components/external/CampaignLaneCard.test.tsx:142<br>client/src/components/external/CampaignStepLaunchButton.test.tsx:70 (no claim) |
| 319 | FR-01.33 | 775 | B | client/e2e/flows/campaign-board-live-progress.spec.ts:38 (not in CI) |
| 320 | FR-01.33 | 777 | B | server/src/core/campaign-status-json.test.ts:41 (no claim)<br>server/src/core/campaign-store.test.ts:136 (no claim)<br>server/src/core/campaign-store.test.ts:123 (no claim) |
| 321 | FR-01.33 | 780 | B | client/e2e/flows/117-board-desk.spec.ts:320 (no claim) (not in CI) |
| 322 | FR-01.33 | 786 | B | client/src/components/external/CampaignLaneCard.test.tsx:76 |
| 323 | FR-01.33 | 790 | B | client/e2e/flows/117-board-desk.spec.ts:345 (not in CI)<br>client/e2e/flows/117-board-desk.spec.ts:104 (no claim) (not in CI) |
| 324 | FR-01.33 | 795 | B | client/e2e/flows/campaign-status-filter.spec.ts:55 (not in CI)<br>client/src/components/external/CampaignLaneCard.test.tsx:154 |
| 325 | FR-01.33 | 804 | B | server/src/routes/campaigns.test.ts:189<br>client/e2e/flows/start-campaign-action.spec.ts:33 (not in CI) |
| 326 | FR-01.33 | 816 | B | server/src/core/triage-enrich.test.ts:211 (no claim) |
| 327 | FR-01.33 | 822 | B | client/src/components/triage/TriageDetailModal.test.tsx:335 (no claim)<br>client/src/components/triage/TriageDetailModal.test.tsx:368 (no claim)<br>client/e2e/flows/start-campaign-action.spec.ts:33 (not in CI) |
| 328 | FR-01.33 | 829 | B | client/e2e/flows/campaign-attached-run-guard.spec.ts:40 (not in CI)<br>server/src/external/launch/__tests__/campaign-step-branch.test.ts:144<br>server/src/external/launch/__tests__/campaign-branch.test.ts:162 |
| 329 | FR-01.33 | 845 | B | client/e2e/flows/campaign-board-live-progress.spec.ts:38 (not in CI)<br>client/src/components/external/CampaignLaneCard.test.tsx:102 |
| 330 | FR-01.33 | 865 | B | client/e2e/flows/campaign-dismiss.spec.ts:30 (not in CI)<br>client/src/lib/campaignsApi.selectors.test.ts:242 (no claim)<br>client/src/lib/campaignsApi.selectors.test.ts:155 |
| 331 | FR-01.33 | 886 | B | client/e2e/flows/campaign-dag-view.spec.ts:111 (not in CI)<br>client/src/components/external/CampaignStripAction.test.tsx:80 (no claim) |
| 332 | FR-01.33 | 887 | B | client/e2e/flows/campaign-dag-view.spec.ts:175 (not in CI)<br>client/src/components/external/CampaignDagSteps.test.tsx:228 |
| 333 | FR-01.33 | 888 | B | client/src/components/external/CampaignDagSteps.test.tsx:228<br>client/e2e/flows/campaign-dag-view.spec.ts:111 (not in CI)<br>server/src/external/launch/__tests__/campaign-step-branch.failopen.test.ts:94 (no claim)<br>server/src/external/launch/__tests__/campaign-step-branch.readiness.test.ts:81 (no claim) |
| 334 | FR-01.33 | 889 | B | server/src/core/campaign-loop-state.worktree.test.ts:32 (no claim)<br>client/e2e/flows/campaign-dag-view.spec.ts:162 (not in CI) |
| 335 | FR-01.33 | 890 | B | server/src/routes/campaigns.worktree.test.ts:99<br>server/src/routes/campaigns.worktree.test.ts:93 |
| 336 | FR-01.33 | 895 | B | server/src/routes/campaigns.worktree.test.ts:219<br>server/src/routes/campaigns.worktree.test.ts:241 |
| 337 | FR-01.33 | 900 | B | client/src/lib/campaignsApi.selectors.test.ts:165<br>server/src/routes/campaigns.worktree.test.ts:252 |
| 338 | FR-01.33 | 911 | B | client/src/components/external/CampaignStripLaunchGuard.test.tsx:157 (no claim) |
| 339 | FR-01.35 | 915 | B | client/src/components/external/SmartViewer.test.tsx:146<br>client/src/components/external/SmartViewer.test.tsx:155 |
| 340 | FR-01.35 | 918 | B | client/src/lib/markdownTiptap.test.ts:67<br>client/src/lib/markdownTiptap.test.ts:86 |
| 341 | FR-01.35 | 922 | B | client/src/lib/markdownTiptap.test.ts:192<br>client/src/lib/markdownRawHtmlBlock.detect.test.ts:50 |
| 342 | FR-01.35 | 926 | B | client/e2e/flows/markdown-editor.spec.ts:241 (not in CI)<br>client/src/lib/markdownRawHtmlBlock.test.ts:123 |
| 343 | FR-01.35 | 936 | B | client/e2e/flows/markdown-editor.spec.ts:151 (not in CI)<br>client/src/components/external/SmartViewer/MarkdownDiffView.test.tsx:27 |
| 344 | FR-01.35 | 940 | B | server/src/external/file-write-route.test.ts:193<br>client/e2e/flows/markdown-editor.spec.ts:27 (not in CI) |
| 345 | FR-01.35 | 945 | B | client/src/components/external/SmartViewer/MarkdownEditorModal.test.tsx:113<br>client/e2e/flows/markdown-editor.spec.ts:98 (not in CI)<br>server/src/external/file-write-route.test.ts:180 |
| 346 | FR-01.35 | 950 | B | server/src/external/file-write-route.test.ts:224<br>server/src/external/file-write-route.test.ts:170<br>server/src/external/file/__tests__/write-symlink-guard.test.ts:135 (no claim) |
| 347 | FR-01.35 | 959 | B | client/src/components/external/SmartViewer/MarkdownEditorToolbar.test.tsx:61<br>client/src/components/external/SmartViewer/MarkdownEditorToolbar.test.tsx:38<br>client/e2e/flows/markdown-editor.spec.ts:66 (not in CI) |
| 348 | FR-01.35 | 968 | B | client/e2e/flows/md-editor-table-editing.spec.ts:48<br>client/src/lib/markdownTablePreserve.test.ts:32 |
| 349 | FR-01.35 | 969 | B | client/e2e/flows/md-editor-table-editing.spec.ts:48<br>client/src/lib/markdownTablePreserve.test.ts:73<br>client/e2e/flows/md-editor-table-editing.spec.ts:78 |
| 350 | FR-01.35 | 970 | B | client/e2e/flows/md-editor-untouched-blocks.spec.ts:65<br>client/src/lib/markdownRawHtmlBlock.test.ts:198 |
| 351 | FR-01.38 | 976 | B | client/e2e/flows/117-task-detail-app.spec.ts:178 (not in CI)<br>client/e2e/flows/117-task-detail-app.spec.ts:213 (not in CI)<br>client/e2e/flows/117b-task-detail-rotation.spec.ts:99 (not in CI) |
| 352 | FR-01.38 | 977 | B | client/e2e/flows/98-sidebar-collapse-persist.spec.ts:20 (no claim) (not in CI)<br>client/src/components/sidebar/SidebarNav.test.tsx:119 |
| 353 | FR-01.38 | 978 | B | client/src/components/external/TaskBoardColumns.test.tsx:220<br>client/e2e/flows/117-board-desk.spec.ts:78 (not in CI)<br>client/e2e/flows/tablet-mobile-polish.spec.ts:97 (not in CI) |
| 354 | FR-01.38 | 979 | B | client/e2e/flows/117-task-detail-app.spec.ts:178 (not in CI)<br>client/e2e/flows/117-task-detail-app.spec.ts:213 (not in CI)<br>client/e2e/flows/117b-task-detail-rotation.spec.ts:78 (not in CI) |
| 355 | FR-01.38 | 980 | B | client/e2e/flows/tablet-mobile-polish.spec.ts:191 (not in CI) |
| 356 | FR-01.38 | 982 | B | client/e2e/flows/delivery-performance.spec.ts:50 (not in CI) |
| 357 | FR-01.38 | 983 | B | server/src/test/spa-fallback.test.ts:82 |
| 358 | FR-01.38 | 984 | B | client/e2e/flows/delivery-performance.spec.ts:86 (not in CI) |
| 359 | FR-01.38 | 985 | B | client/build/delivery.test.ts:181 |
| 360 | FR-01.38 | 986 | B | client/e2e/flows/delivery-performance.spec.ts:142 (not in CI) |
| 361 | FR-01.38 | 987 | B | client/src/lib/lazyPage.test.tsx:188<br>client/src/lib/lazyPage.test.tsx:180<br>client/e2e/flows/delivery-performance.spec.ts:192 (not in CI) |
| 362 | FR-01.38 | 988 | B | client/e2e/flows/112-touch-foundations.spec.ts:146 (not in CI)<br>client/e2e/flows/112-touch-foundations.spec.ts:140 (not in CI) |
| 363 | FR-01.38 | 989 | B | client/e2e/flows/80-tablet-responsive.spec.ts:185 (not in CI) |
| 364 | FR-01.38 | 990 | B | client/e2e/flows/112-touch-foundations.spec.ts:131 (not in CI)<br>client/e2e/flows/116b-board-touch-sizes.spec.ts:50 (not in CI) |
| 365 | FR-01.38 | 991 | B | client/e2e/flows/112-touch-foundations.spec.ts:186 (not in CI) |
| 366 | FR-01.38 | 992 | B | client/e2e/flows/112-touch-foundations.spec.ts:157 (not in CI) |
| 367 | FR-01.38 | 993 | B | client/src/layouts/MainLayout.test.tsx:139 |
| 368 | FR-01.38 | 994 | B | client/e2e/flows/113-mobile-shell.spec.ts:55 (not in CI)<br>client/src/pages/MoreDiagnostics.phone.test.tsx:43 |
| 369 | FR-01.38 | 995 | B | client/src/components/sidebar/SidebarNav.test.tsx:148<br>client/src/components/sidebar/SidebarNav.test.tsx:119 |
| 370 | FR-01.38 | 996 | B | client/e2e/flows/113-mobile-shell.spec.ts:188 (not in CI)<br>client/src/components/shell/HeaderSearch.test.tsx:59 |
| 371 | FR-01.38 | 997 | B | client/e2e/flows/113-mobile-shell.spec.ts:219 (not in CI) |
| 372 | FR-01.38 | 998 | B | client/e2e/flows/113-mobile-shell.spec.ts:108 (not in CI)<br>client/src/components/common/Sheet.test.tsx:62<br>client/src/components/external/TaskCardActionSheet.test.tsx:37 |
| 373 | FR-01.38 | 999 | B | client/e2e/flows/113-mobile-shell.spec.ts:251 (not in CI) |
| 374 | FR-01.38 | 1000 | B | client/src/styles/top-bar.test.ts:35<br>client/src/styles/top-bar.test.ts:44 |
| 375 | FR-01.38 | 1001 | N | - |
| 376 | FR-01.38 | 1002 | B | client/src/pages/SettingsPage.phone.test.tsx:86<br>client/e2e/flows/117-settings-diag-more.spec.ts:39 (not in CI) |
| 377 | FR-01.38 | 1003 | B | client/src/pages/SettingsPage.phone.test.tsx:141 |
| 378 | FR-01.38 | 1004 | B | client/e2e/flows/117-settings-diag-more.spec.ts:170 (not in CI) |
| 379 | FR-01.38 | 1005 | B | client/src/pages/MoreDiagnostics.phone.test.tsx:55<br>client/src/pages/MoreDiagnostics.phone.test.tsx:43 |
| 380 | FR-01.38 | 1006 | P | client/src/components/common/RouteError.test.tsx:19 |
| 381 | FR-01.38 | 1007 | B | client/e2e/flows/116-board-phone.spec.ts:80 (not in CI) |
| 382 | FR-01.38 | 1008 | B | client/src/lib/columnMoveUndo.test.ts:18<br>client/src/components/external/useDoneGuard.undo.test.tsx:69<br>client/src/components/external/useDoneGuard.undo.test.tsx:50 |
| 383 | FR-01.38 | 1009 | B | client/src/components/external/PhoneBoard.test.tsx:145<br>client/src/components/external/PhoneBoard.test.tsx:110 |
| 384 | FR-01.38 | 1010 | B | client/e2e/flows/116-board-phone.spec.ts:153 (not in CI)<br>client/src/components/external/BoardLanes.test.tsx:61 |
| 385 | FR-01.38 | 1011 | B | client/src/components/external/PhoneBoard.test.tsx:162<br>client/e2e/flows/116-board-phone.spec.ts:439 (not in CI) |
| 386 | FR-01.38 | 1012 | N | - |
| 387 | FR-01.38 | 1013 | B | client/src/components/common/FormDialog.test.tsx:25<br>client/e2e/flows/mobile-triage-form-layout.spec.ts:94 (not in CI) |
| 388 | FR-01.38 | 1014 | B | client/e2e/flows/116-board-phone.spec.ts:292 (not in CI) |
| 389 | FR-01.38 | 1015 | B | client/src/components/external/TaskCardActionSheet.test.tsx:37<br>client/e2e/flows/117-task-detail-app.spec.ts:165 (not in CI) |
| 390 | FR-01.38 | 1016 | B | client/src/components/shipslog/LogEntryList.test.tsx:149 |
| 391 | FR-01.38 | 1017 | B | client/src/components/external/TaskDetailHeader.phone.test.tsx:126<br>client/e2e/flows/A20-mobile-visual-fixes.spec.ts:54 (not in CI)<br>client/e2e/flows/tablet-mobile-polish.spec.ts:191 (not in CI) |
| 392 | FR-01.38 | 1018 | B | client/build/staging.test.ts:82<br>client/build/promote.failures.test.ts:32 |
| 393 | FR-01.38 | 1019 | B | client/build/promote.test.ts:52<br>client/build/promote.test.ts:24 |
| 394 | FR-01.38 | 1020 | B | client/e2e/flows/118-inbox-devices.spec.ts:107 (not in CI) |
| 395 | FR-01.38 | 1021 | B | client/e2e/flows/118-inbox-devices.spec.ts:166 (not in CI) |
| 396 | FR-01.38 | 1022 | B | client/e2e/flows/118-inbox-devices.spec.ts:137 (not in CI)<br>client/src/pages/inbox/InboxPage.devices.test.tsx:142 |
| 397 | FR-01.38 | 1023 | B | client/src/pages/inbox/InboxPage.devices.test.tsx:225<br>client/e2e/flows/118-inbox-devices.spec.ts:276 (not in CI)<br>client/src/pages/inbox/InboxPage.devices.test.tsx:178 |
| 398 | FR-01.38 | 1024 | B | client/e2e/flows/118-inbox-devices.spec.ts:220 (not in CI) |
| 399 | FR-01.38 | 1025 | B | client/e2e/flows/118-inbox-devices.spec.ts:276 (not in CI) |
| 400 | FR-01.38 | 1026 | B | client/e2e/flows/118-md-editor-phone.spec.ts:60 (not in CI)<br>client/e2e/flows/118b-md-editor-discard.spec.ts:196 (not in CI) |
| 401 | FR-01.38 | 1027 | B | client/e2e/flows/118-md-editor-phone.spec.ts:178 (not in CI) |
| 402 | FR-01.38 | 1028 | B | client/e2e/flows/118b-md-editor-discard.spec.ts:59 (not in CI)<br>client/e2e/flows/118b-md-editor-discard.spec.ts:135 (not in CI) |
| 403 | FR-01.38 | 1029 | B | client/e2e/flows/117-board-desk.spec.ts:78 (not in CI)<br>client/e2e/flows/80b-tablet-responsive-desktop.spec.ts:61 (not in CI) |
| 404 | FR-01.38 | 1030 | B | client/e2e/flows/117-board-desk.spec.ts:119 (not in CI) |
| 405 | FR-01.38 | 1031 | B | client/e2e/flows/117-board-desk.spec.ts:148 (not in CI) |
| 406 | FR-01.38 | 1032 | B | client/e2e/flows/117-board-desk.spec.ts:171 (not in CI)<br>client/e2e/flows/117-board-desk.spec.ts:235 (not in CI) |
| 407 | FR-01.43 | 1036 | B | server/src/external/compliance-route.test.ts:115<br>server/src/core/compliance-reader.test.ts:43 (no claim) |
| 408 | FR-01.43 | 1041 | B | client/src/components/compliance/ComplianceGradeBadge.test.tsx:44<br>server/src/external/compliance-route.test.ts:137 |
| 409 | FR-01.43 | 1043 | B | client/src/components/compliance/ComplianceGradeBadge.test.tsx:51<br>server/src/core/compliance-reader.test.ts:145 (no claim) |
| 410 | FR-01.43 | 1045 | B | server/src/external/compliance-route.test.ts:89 |
| 411 | FR-01.43 | 1048 | B | server/src/core/compliance-reader.test.ts:90 (no claim)<br>server/src/core/compliance-reader.test.ts:130 (no claim) |
| 412 | FR-01.43 | 1051 | B | client/src/components/compliance/ComplianceGradeBadge.test.tsx:58<br>client/src/components/compliance/ComplianceGradeBadge.test.tsx:70<br>client/e2e/flows/95-compliance-grade.spec.ts:131 (not in CI) |
| 413 | FR-01.43 | 1055 | B | client/src/components/compliance/ComplianceDetailModal.test.tsx:35<br>client/src/components/compliance/ComplianceGradeBadge.test.tsx:80 |
| 414 | FR-01.59 | 1064 | B | client/src/components/shipslog/ShipsLogDocumentsPanel.intent.test.tsx:39<br>client/e2e/flows/A16c-shipslog-intent-view.spec.ts:66 (not in CI)<br>client/e2e/flows/A16c-shipslog-intent-view.spec.ts:81 (not in CI) |
| 415 | FR-01.59 | 1065 | B | client/src/lib/intentLabels.test.ts:23<br>client/e2e/flows/A16c-shipslog-intent-view.spec.ts:66 (not in CI) |
| 416 | FR-01.59 | 1066 | B | client/src/components/shipslog/IntentReportDialog.test.tsx:53<br>client/src/components/shipslog/ShipsLogDocumentsPanel.intent.test.tsx:48 |
| 417 | FR-01.66 | 1074 | B | client/e2e/flows/mission-artifacts-s1.spec.ts:80 (not in CI)<br>server/src/external/mission-context/routes.integrity.test.ts:51 |
| 418 | FR-01.66 | 1083 | B | client/e2e/flows/mission-artifacts-s3-tab-hide.spec.ts:50 (not in CI)<br>server/src/core/mission-context/scenario.test.ts:63<br>server/src/core/mission-context/scenario.custom-actions.test.ts:114 |
| 419 | FR-01.66 | 1090 | B | client/src/lib/missionArtifacts.test.ts:63<br>client/src/lib/missionArtifacts.test.ts:70<br>client/src/components/external/mission/MissionBody.context.test.tsx:162 |
| 420 | FR-01.66 | 1094 | B | client/e2e/flows/mission-artifacts-s1.spec.ts:160 (not in CI)<br>client/src/components/external/mission/MissionArtifactPanel.test.tsx:229 |
| 421 | FR-01.66 | 1098 | B | server/src/core/mission-context/merge-check.squash.test.ts:68 (conditional)<br>server/src/core/mission-context/merge-check.squash.test.ts:78 (conditional)<br>server/src/core/mission-context/merge-check.test.ts:104 |
| 422 | FR-01.66 | 1104 | B | server/src/external/mission-context/routes.test.ts:255<br>server/src/external/mission-context/routes.test.ts:226 |
| 423 | FR-01.66 | 1110 | B | server/src/core/mission-context/worktree-roots.test.ts:72<br>server/src/core/mission-context/worktree-roots.test.ts:90<br>server/src/external/mission-context/routes.documents.test.ts:183 |
| 424 | FR-01.66 | 1117 | B | client/src/components/external/mission/Instruments.test.tsx:146<br>client/src/lib/missionArtifacts.tests-chip.test.ts:47<br>client/src/components/external/mission/Instruments.test.tsx:135 |
| 425 | FR-01.66 | 1121 | B | server/src/core/mission-context/resolver.tests-gate.test.ts:79<br>server/src/core/mission-context/resolver.tests-gate.test.ts:93<br>client/src/components/external/mission/MissionTestsDetail.counts.test.tsx:55 |
| 426 | FR-01.66 | 1132 | B | server/src/core/mission-context/artifacts-requirement-lifecycle.test.ts:35<br>server/src/core/mission-context/artifacts-requirement-lifecycle.test.ts:17 |
| 427 | FR-01.66 | 1148 | B | client/e2e/flows/mission-artifacts-s2.spec.ts:65 (not in CI)<br>client/e2e/flows/mission-artifacts-s2.spec.ts:91 (not in CI) |
| 428 | FR-01.66 | 1170 | B | client/e2e/flows/mission-artifacts-s3.spec.ts:81 (not in CI)<br>server/src/external/mission-context/routes.slice3.test.ts:155 |
| 429 | FR-01.66 | 1197 | B | server/src/core/mission-context/decisions-composed.test.ts:54<br>client/e2e/flows/mission-decisions-drops.spec.ts:120 (not in CI) |
| 430 | FR-01.66 | 1221 | B | client/e2e/flows/mission-artifacts-s4.spec.ts:75 (not in CI)<br>client/src/lib/stage-derivation.test.ts:69<br>client/e2e/flows/mission-artifacts-s4.spec.ts:152 (not in CI) |
| 431 | FR-01.66 | 1244 | B | client/e2e/flows/mission-run-identity-recovery.spec.ts:198 (not in CI)<br>client/e2e/flows/mission-run-identity-recovery.spec.ts:240 (not in CI) |
| 432 | FR-01.66 | 1271 | B | client/e2e/flows/mission-artifacts-s2.spec.ts:130 (not in CI)<br>client/e2e/flows/mission-artifacts-s2.spec.ts:231 (not in CI) |
| 433 | FR-01.66 | 1286 | B | client/e2e/flows/mission-viewer-scroll-popout.spec.ts:70 (not in CI)<br>client/src/components/external/mission/MissionArtifactPanel.test.tsx:138 |
| 434 | FR-01.66 | 1301 | B | client/src/components/external/mission/MissionSlice2Details.unknown-review.test.tsx:66<br>client/src/components/external/mission/MissionSlice2Details.unknown-review.test.tsx:71<br>server/src/test/mission-context-review-type-widening.test.ts:41 |
| 435 | FR-01.66 | 1329 | B | client/e2e/flows/mission-feed-content.spec.ts:145 (not in CI)<br>client/e2e/flows/mission-feed-content.spec.ts:121 (not in CI)<br>client/src/lib/missionActivityFeedFields.test.ts:122 |
| 436 | FR-01.66 | 1355 | B | client/e2e/flows/mission-feed-transcript-fidelity.spec.ts:110 (not in CI)<br>client/src/lib/missionActivityFeedClassify.test.ts:147 (no claim)<br>server/src/core/mission-context/run-id-recovery-user-lines.test.ts:25 |
| 437 | FR-01.66 | 1378 | B | client/src/components/external/CreateMenuSplitButton.test.tsx:50 (no claim)<br>client/e2e/flows/76-intent-launcher-front-door.spec.ts:28 (no claim) (not in CI) |
| 438 | FR-01.66 | 1385 | B | client/src/components/external/ProjectCreateCascade.test.tsx:201 (no claim)<br>client/src/components/external/CreateMenuSplitButton.test.tsx:50 (no claim) |
| 439 | FR-01.66 | 1390 | B | client/src/pages/ProjectsPage.test.tsx:205 (no claim) |
| 440 | FR-01.66 | 1395 | B | client/e2e/flows/76-intent-launcher-front-door.spec.ts:54 (no claim) (not in CI)<br>client/src/components/wizard/IntentWizard/IntentWizard.test.tsx:73 (no claim) |
| 441 | FR-01.66 | 1399 | B | client/src/pages/ShipsLogPage.test.tsx:154 (no claim)<br>client/e2e/flows/76-intent-launcher-front-door.spec.ts:65 (no claim) (not in CI) |
| 442 | FR-01.66 | 1404 | B | client/e2e/flows/mission-feed-explanation.spec.ts:75 (not in CI)<br>client/src/lib/missionActivityFeed.explanation.test.ts:103 |
| 443 | FR-01.66 | 1432 | B | server/src/core/mission-context/artifacts-tests-ac.test.ts:30<br>client/e2e/flows/mission-artifacts-s2-ac-coverage.spec.ts:72 (not in CI)<br>server/src/core/mission-context/artifacts-tests-ac.test.ts:35 |
| 444 | FR-01.70 | 1443 | B | server/src/external/org/__tests__/file-read-write.test.ts:80<br>server/src/external/org/__tests__/file-read-write.test.ts:127<br>server/src/external/org/__tests__/no-leadsroot-file-put.test.ts:124 (no claim) |
| 445 | FR-01.70 | 1456 | B | server/src/external/org/__tests__/beat-register-release.test.ts:82 (no claim)<br>server/src/external/org/__tests__/beat-register-confidence-probes.test.ts:83 (no claim) |
| 446 | FR-01.70 | 1471 | B | server/src/external/org/__tests__/last-run.test.ts:52 (no claim)<br>server/src/external/org/__tests__/last-run.test.ts:65 (no claim)<br>server/src/routes/__tests__/org-leads-staleness-register.test.ts:41 (no claim) |
| 447 | FR-01.70 | 1482 | B | server/src/external/org/__tests__/beat-register.test.ts:99 (no claim)<br>server/src/external/org/__tests__/beat-register-confidence-probes.test.ts:55 (no claim) |
| 448 | FR-01.70 | 1489 | B | server/src/external/org/__tests__/file-read-write.test.ts:80<br>server/src/external/org/__tests__/file-read-write.test.ts:127 |
| 449 | FR-01.71 | 1499 | B | client/e2e/flows/org-page.spec.ts:120 (not in CI)<br>client/src/components/org/OrgSharedDocs.test.tsx:40 |
| 450 | FR-01.71 | 1512 | B | client/e2e/flows/org-page.spec.ts:57 (not in CI) |
| 451 | FR-01.71 | 1523 | B | client/e2e/flows/org-page.spec.ts:235 (not in CI)<br>client/src/components/org/LeadCard.test.tsx:63<br>server/src/routes/__tests__/org-assistant-edit.test.ts:203 |
| 452 | FR-01.71 | 1531 | B | client/e2e/flows/org-page.spec.ts:171 (not in CI)<br>client/src/pages/OrgPage.thread.test.tsx:102<br>client/src/components/org/OrgThread.test.tsx:100 (no claim) |
| 453 | FR-01.71 | 1542 | B | server/src/routes/__tests__/org-leads-staleness-register.test.ts:41<br>client/src/components/org/LeadCard.staleness.test.tsx:62 |
| 454 | FR-01.71 | 1559 | B | client/e2e/flows/org-page.decisions-proposed.spec.ts:76 (not in CI)<br>client/e2e/flows/org-page.decisions-proposed.spec.ts:51 (not in CI) |
| 455 | FR-01.71 | 1580 | B | client/e2e/flows/lead-inventory-page.spec.ts:142 (not in CI)<br>server/src/routes/__tests__/org-inventory.test.ts:58 |
| 456 | FR-01.71 | 1600 | B | client/e2e/flows/org-page.decisions-proposed-reject.spec.ts:47 (not in CI)<br>client/src/components/org/OrgDecisionsProposedModal.reject.test.tsx:47 |
| 457 | FR-01.71 | 1601 | B | client/e2e/flows/org-page.decisions-proposed-reject.spec.ts:47 (not in CI)<br>server/src/external/org/__tests__/reject.test.ts:140 |
| 458 | FR-01.71 | 1603 | B | client/e2e/flows/org-page.decisions-proposed-entry-view.spec.ts:55 (not in CI)<br>client/e2e/flows/org-page.decisions-proposed-entry-view.spec.ts:83 (not in CI) |
| 459 | FR-01.71 | 1613 | B | client/e2e/flows/org-page.decisions-proposed-edit.spec.ts:47 (not in CI)<br>server/src/external/org/__tests__/countersign-edit.test.ts:61 |
| 460 | FR-01.71 | 1619 | B | server/src/external/org/__tests__/countersign-edit.test.ts:118<br>client/e2e/flows/org-page.decisions-proposed-edit.spec.ts:47 (not in CI) |
| 461 | FR-01.71 | 1624 | B | client/e2e/flows/org-page.decisions-proposed-hardening.spec.ts:62 (not in CI) |
| 462 | FR-01.71 | 1628 | B | client/e2e/flows/org-page.decisions-proposed-hardening.spec.ts:83 (not in CI)<br>server/src/external/org/__tests__/decisions-hardening.test.ts:88<br>client/src/components/org/OrgDecisionsProposedModal.hardening.test.tsx:100 |
| 463 | FR-01.71 | 1632 | B | server/src/external/org/__tests__/decisions-hardening.test.ts:109<br>server/src/external/org/__tests__/decisions-hardening.test.ts:125 |
| 464 | FR-01.71 | 1636 | B | client/e2e/flows/org-page.decisions-proposed-hardening.spec.ts:50 (not in CI)<br>client/src/components/org/OrgDecisionsProposedModal.hardening.test.tsx:49 |
| 465 | FR-01.71 | 1640 | B | server/src/external/org/__tests__/decisions-hardening.test.ts:38<br>server/src/routes/__tests__/org-cli-read-gate.test.ts:74 |
| 466 | FR-01.71 | 1643 | B | server/src/external/org/__tests__/countersign-edit.hardening.test.ts:108<br>server/src/external/org/__tests__/decisions-hardening.text-rules.test.ts:104<br>server/src/external/org/__tests__/decisions-hardening.text-rules.test.ts:121 |
| 467 | FR-01.71 | 1648 | B | server/src/external/org/__tests__/confusables.test.ts:31<br>server/src/external/org/__tests__/confusables.test.ts:54 |
| 468 | FR-01.71 | 1654 | B | client/e2e/flows/org-page.decisions-proposed-closeout.spec.ts:33 (not in CI)<br>client/src/components/org/OrgDecisionsProposedModal.closeout.test.tsx:144 |
| 469 | FR-01.71 | 1661 | B | server/src/external/org/__tests__/decisions-limits-closeout.test.ts:63<br>server/src/external/org/__tests__/decisions-limits-closeout.test.ts:88 |
| 470 | FR-01.71 | 1668 | B | server/src/external/org/__tests__/decisions-limits-closeout.test.ts:100<br>client/src/components/org/OrgDecisionsProposedModal.closeout.test.tsx:162 |
| 471 | FR-01.71 | 1674 | B | server/src/external/org/__tests__/decisions-limits-closeout.test.ts:170<br>client/src/components/org/OrgDecisionsProposedModal.closeout.test.tsx:189 |
| 472 | FR-01.71 | 1680 | B | server/src/external/org/__tests__/evidence-line-quote.test.ts:132 |
| 473 | FR-01.71 | 1687 | B | client/e2e/flows/org-page.decisions-proposed-evidence-forms.spec.ts:34 (not in CI)<br>server/src/external/org/__tests__/evidence-pointer-forms.test.ts:190<br>client/src/lib/orgProposedView.evidence-forms.test.ts:23 |
| 474 | FR-01.71 | 1696 | B | client/e2e/flows/org-page.decisions-rejected.spec.ts:51 (not in CI)<br>server/src/external/org/__tests__/decisions-rejected.test.ts:103<br>server/src/external/org/__tests__/decisions-rejected.test.ts:164 |
| 475 | FR-01.71 | 1703 | B | server/src/external/org/__tests__/decisions-rejected.test.ts:177<br>server/src/external/org/__tests__/decisions-countersign-note.test.ts:127<br>client/e2e/flows/org-page.decisions-rejected.spec.ts:51 (not in CI) |
| 476 | FR-01.71 | 1707 | B | server/src/external/org/__tests__/decisions-countersign-note.test.ts:50 |
| 477 | FR-01.71 | 1711 | B | server/src/external/org/__tests__/decision-log-countersigned-sample.test.ts:64<br>server/src/external/org/__tests__/decision-record-evidence.test.ts:98<br>client/src/lib/orgProposedView.record-evidence.test.ts:29 |
| 478 | FR-01.71 | 1721 | B | client/src/components/org/DecisionEntryRow.record-evidence.test.tsx:100<br>server/src/external/org/__tests__/decision-log-countersigned-sample.test.ts:52 |
| 479 | FR-01.71 | 1729 | B | client/e2e/flows/org-page.spec.ts:158 (not in CI)<br>server/src/external/org/__tests__/org-chart.test.ts:42<br>client/src/components/org/LeadCard.test.tsx:33 |
| 480 | FR-01.71 | 1733 | B | server/src/core/leadwright-state-reader.test.ts:85 |
| 481 | FR-01.71 | 1737 | B | server/src/core/leadwright-cli-client.test.ts:142 |
| 482 | FR-01.71 | 1746 | B | server/src/routes/__tests__/org-approvals.guard.test.ts:95<br>server/src/routes/__tests__/org-approvals.guard.test.ts:116<br>server/src/lib/operator-route-guard.test.ts:86 |
| 483 | FR-01.71 | 1753 | B | server/src/routes/__tests__/org-docs.test.ts:65<br>server/src/external/org/__tests__/lead-doc-read.test.ts:77 |
| 484 | FR-01.71 | 1757 | B | server/src/core/leadwright-state-reader.test.ts:126 |
| 485 | FR-01.71 | 1761 | B | client/e2e/flows/assistant-page.spec.ts:72 (not in CI)<br>client/src/pages/AssistantPage.test.tsx:107 |
| 486 | FR-01.71 | 1765 | B | client/src/pages/AssistantPage.test.tsx:136 |
| 487 | FR-01.71 | 1769 | B | client/src/pages/AssistantPage.test.tsx:155<br>client/src/pages/AssistantPage.test.tsx:169 |
| 488 | FR-01.71 | 1773 | B | server/src/core/leadwright-cli-env.test.ts:88 |
| 489 | FR-01.71 | 1778 | B | server/src/lib/operator-route-guard.rotation.test.ts:32 |
| 490 | FR-01.71 | 1781 | B | client/src/components/org/OrgChart.test.tsx:102<br>client/e2e/flows/org-chart-archived.spec.ts:49 (not in CI) |
| 491 | FR-01.71 | 1785 | B | client/src/components/org/OrgArchivedList.test.tsx:69<br>client/e2e/flows/org-chart-archived.spec.ts:73 (not in CI)<br>server/src/routes/__tests__/org-archived.test.ts:144 |
| 492 | FR-01.71 | 1790 | B | client/src/components/org/OrgArchivedList.test.tsx:91<br>client/src/components/org/OrgArchivedList.test.tsx:126 |
| 493 | FR-01.71 | 1796 | B | server/src/routes/__tests__/org-cli-read-gate.test.ts:74<br>server/src/routes/__tests__/org-cli-read-gate.test.ts:151 |
| 494 | FR-01.71 | 1801 | B | client/src/pages/inbox/FoldReminders.test.tsx:49<br>server/src/routes/__tests__/org-learnings.fold.test.ts:125 |
| 495 | FR-01.71 | 1805 | B | client/src/components/org/assistant/AssistantLearned.test.tsx:58<br>client/e2e/flows/fold-learnings.spec.ts:62 (not in CI)<br>server/src/routes/__tests__/org-learnings.fold.test.ts:32 |
| 496 | FR-01.71 | 1810 | B | server/src/routes/__tests__/org-approvals.test.ts:20<br>server/src/routes/__tests__/org-approvals.leadwright.test.ts:91 (conditional) |
| 497 | FR-01.71 | 1814 | B | client/src/pages/inbox/AssistantItems.test.tsx:86 |
| 498 | FR-01.71 | 1818 | B | server/src/routes/__tests__/org-approvals.trust.test.ts:13<br>client/src/components/org/assistant/AssistantTrust.test.tsx:106<br>client/e2e/flows/approvals-trust.spec.ts:58 (not in CI) |
| 499 | FR-01.71 | 1823 | B | server/src/routes/__tests__/org-approvals.guard.test.ts:95<br>server/src/routes/__tests__/org-approvals.guard.test.ts:116 |
| 500 | FR-01.71 | 1829 | B | client/e2e/flows/assistant-item-actions.spec.ts:49 (not in CI)<br>client/e2e/flows/assistant-item-actions.spec.ts:77 (not in CI) |
| 501 | FR-01.71 | 1830 | B | client/src/components/assistant-items/AssistantItemActions.test.tsx:127<br>client/e2e/flows/assistant-item-actions.spec.ts:77 (not in CI) |
| 502 | FR-01.71 | 1831 | B | server/src/routes/__tests__/org-approvals.hardening.test.ts:183 |
| 503 | FR-01.71 | 1832 | B | client/src/pages/AssistantPage.edit.test.tsx:26<br>client/e2e/flows/assistant-edit.spec.ts:54 (not in CI)<br>server/src/routes/__tests__/org-assistant-edit.test.ts:92 |
| 504 | FR-01.71 | 1833 | B | client/src/pages/AssistantPage.edit.skillfix.test.tsx:24<br>server/src/routes/__tests__/org-assistant-edit.test.ts:120 |
| 505 | FR-01.71 | 1834 | B | client/src/pages/AssistantPage.edit.skillfix.test.tsx:133<br>client/src/pages/AssistantPage.edit.skillfix.test.tsx:96 |
| 506 | FR-01.71 | 1835 | B | client/src/components/wizard/AssistantWizard/AssistantWizard.test.tsx:170<br>client/src/pages/AssistantPage.edit.skillfix.test.tsx:107 |
| 507 | FR-01.71 | 1836 | B | server/src/core/leadwright-cli-client.hardening.test.ts:149 (no claim) |
| 508 | FR-01.71 | 1837 | B | client/src/components/org/assistant/AssistantLearned.lines.test.tsx:185<br>server/src/routes/__tests__/org-learning-lines.test.ts:162 |
| 509 | FR-01.71 | 1838 | B | server/src/routes/__tests__/org-learning-lines.test.ts:150 |
| 510 | FR-01.71 | 1839 | B | server/src/routes/__tests__/org-learning-lines.test.ts:65<br>client/src/components/org/assistant/AssistantLearned.lines.test.tsx:211 |
| 511 | FR-01.71 | 1840 | B | server/src/external/org/__tests__/no-leadsroot-file-put.test.ts:129 |
| 512 | FR-01.71 | 1841 | B | server/src/routes/org-assistant-wizard.skill.test.ts:59 (no claim) |
| 513 | FR-01.71 | 1842 | B | server/src/routes/org-assistant-wizard.hardening.test.ts:26 (no claim)<br>server/src/routes/org-assistant-wizard.hardening.test.ts:54 (no claim) |
| 514 | FR-01.71 | 1843 | B | client/e2e/flows/assistant-messages.spec.ts:39 (not in CI)<br>client/src/components/org/assistant/AssistantMessages.test.tsx:46 |
| 515 | FR-01.71 | 1844 | B | client/src/pages/inbox/AssistantItems.test.tsx:152 |
| 516 | FR-01.71 | 1845 | B | server/src/routes/__tests__/org-approvals.inflight.test.ts:74<br>server/src/routes/__tests__/org-approvals.inflight.test.ts:93 |
| 517 | FR-01.71 | 1846 | P | server/src/lib/resolveTrustedOrigins.null-origin.test.ts:75<br>server/src/routes/__tests__/org-cli-read-gate.test.ts:86<br>server/src/routes/__tests__/org-approvals.hardening.test.ts:183 |
| 518 | FR-01.71 | 1847 | B | client/src/pages/inbox/AssistantItems.watcher.paired.test.tsx:33<br>client/src/pages/inbox/AssistantItems.watcher.test.tsx:39 |
| 519 | FR-01.71 | 1848 | B | client/src/pages/inbox/AssistantItems.watcher.test.tsx:131<br>client/e2e/flows/assistant-watcher-items.spec.ts:103 (not in CI) |
| 520 | FR-01.71 | 1849 | B | client/src/pages/inbox/AssistantItems.watcher.test.tsx:72<br>client/e2e/flows/assistant-watcher-items.spec.ts:93 (not in CI) |
| 521 | FR-01.71 | 1850 | B | client/e2e/flows/114-org-ui-fixes.spec.ts:155 (not in CI)<br>client/e2e/flows/114-org-ui-fixes.spec.ts:229 (not in CI)<br>server/src/routes/__tests__/org-watch.test.ts:14<br>server/src/routes/__tests__/org-watch.test.ts:61 |
| 522 | FR-01.71 | 1851 | B | server/src/external/assistant-answer/answer-route.carryover.test.ts:19 (no claim)<br>server/src/external/assistant-answer/answer-route.carryover.test.ts:61 (no claim) |
| 523 | FR-01.71 | 1852 | B | client/e2e/flows/assistant-watcher-items.spec.ts:117 (not in CI)<br>client/src/pages/inbox/AssistantItems.watcher.paired.test.tsx:90 |
| 524 | FR-01.71 | 1853 | B | client/e2e/flows/114-org-ui-fixes.spec.ts:155 (not in CI)<br>client/e2e/flows/114-org-ui-fixes.spec.ts:188 (not in CI) |
| 525 | FR-01.71 | 1854 | B | client/e2e/flows/114-org-ui-fixes.spec.ts:101 (not in CI) |
| 526 | FR-01.71 | 1855 | B | client/e2e/flows/114-org-ui-fixes.spec.ts:122 (not in CI) |
| 527 | FR-01.71 | 1856 | B | client/e2e/flows/119-org-devices.spec.ts:115 (not in CI)<br>client/e2e/flows/org-chart-archived.spec.ts:49 (not in CI) |
| 528 | FR-01.71 | 1857 | B | client/e2e/flows/119-org-devices.spec.ts:115 (not in CI) |
| 529 | FR-01.71 | 1858 | B | client/e2e/flows/119-org-devices.spec.ts:170 (not in CI) |
| 530 | FR-01.71 | 1859 | B | client/e2e/flows/assistant-item-actions.spec.ts:49 (not in CI)<br>client/src/pages/inbox/AssistantItems.test.tsx:114<br>client/src/components/assistant-items/AssistantItemActions.test.tsx:84 |
| 531 | FR-01.71 | 1860 | B | client/e2e/flows/119-org-devices.spec.ts:190 (not in CI)<br>client/e2e/flows/assistant-edit.spec.ts:101 (not in CI) |
| 532 | FR-01.74 | 1864 | B | client/e2e/flows/runtime-toggle-codex.spec.ts:53 (not in CI)<br>client/e2e/flows/runtime-toggle-codex.spec.ts:107 (not in CI) |
| 533 | FR-01.74 | 1874 | B | server/src/core/launcher-codex.test.ts:83 (no claim)<br>server/src/external/launch/runtime-chokepoint.codextender.test.ts:113 |
| 534 | FR-01.74 | 1883 | B | client/e2e/flows/runtime-toggle-codex.spec.ts:53 (not in CI)<br>client/e2e/flows/runtime-toggle-codex.spec.ts:107 (not in CI)<br>client/src/components/external/RuntimeToggle.test.tsx:59 (no claim) |
| 535 | FR-01.74 | 1890 | B | server/src/core/codex-task-watcher.test.ts:121<br>server/src/core/codex-task-watcher.test.ts:143<br>server/src/core/codex-task-watcher.echo.test.ts:61 |
| 536 | FR-01.74 | 1899 | B | server/src/core/codex-task-watcher.test.ts:183 (no claim)<br>server/src/core/codex-task-watcher.delivery.test.ts:74 (no claim) |
| 537 | FR-01.74 | 1906 | B | server/src/external/launch/runtime-chokepoint.test.ts:94 (no claim)<br>server/src/external/launch/runtime-chokepoint.test.ts:106 (no claim) |
| 538 | FR-01.74 | 1912 | B | server/src/external/launch/runtime-chokepoint.test.ts:199 (no claim) |
| 539 | FR-01.74 | 1920 | B | server/src/external/launch/runtime-chokepoint.codextender.test.ts:113<br>client/e2e/flows/codextender-integration.spec.ts:55 (not in CI) |
| 540 | FR-01.75 | 1969 | B | client/src/components/settings/StackProfilesCard.test.tsx:39<br>client/src/components/settings/StackProfilesCard.test.tsx:50<br>server/src/test/stack-profiles-contract.test.ts:39 |
| 541 | FR-01.75 | 1970 | B | client/src/components/settings/StackProfilesCard.test.tsx:57<br>server/src/routes/stack-profiles.test.ts:77<br>server/src/routes/stack-profiles.test.ts:110 |
| 542 | FR-01.75 | 1971 | B | client/e2e/flows/107-custom-stack-profiles.spec.ts:60 (not in CI)<br>client/src/components/wizard/IntentWizard/customProfile.test.tsx:44<br>client/src/components/wizard/IntentWizard/customProfile.test.tsx:30 |
| 543 | FR-01.75 | 1972 | B | client/src/components/wizard/IntentWizard/adoptSnapshotProfile.test.ts:22<br>client/src/components/wizard/IntentWizard/adoptSnapshotProfile.test.ts:16<br>server/src/core/adopt-scan.test.ts:65 |
| 544 | FR-01.75 | 1973 | B | client/e2e/flows/108-custom-profile-preview-and-adopt.spec.ts:51 (not in CI)<br>client/e2e/flows/108-custom-profile-preview-and-adopt.spec.ts:74 (not in CI)<br>server/src/core/custom-profile-loader.test.ts:136 |
| 545 | FR-01.75 | 1974 | B | client/src/components/wizard/IntentWizard/AdoptResult.live.test.tsx:39<br>client/e2e/flows/108-custom-profile-preview-and-adopt.spec.ts:103 (not in CI)<br>server/src/core/adopt-scan.test.ts:160 |
| 546 | FR-01.75 | 1975 | B | client/src/components/wizard/IntentWizard/AdoptResult.live.test.tsx:120<br>client/src/components/wizard/IntentWizard/AdoptResult.live.test.tsx:100 |
| 547 | FR-01.75 | 1976 | B | client/src/components/wizard/IntentWizard/briefIntakeContract.test.ts:67<br>client/src/components/wizard/IntentWizard/briefIntakeContract.test.ts:96 |
| 548 | FR-01.76 | 1980 | B | client/src/pages/InboxPage.reminders.test.tsx:60<br>client/e2e/flows/inbox-reminders.spec.ts:86 (not in CI) |
| 549 | FR-01.76 | 1981 | B | client/e2e/flows/inbox-reminders.spec.ts:86 (not in CI)<br>client/e2e/flows/inbox-reminders.spec.ts:231 (not in CI)<br>client/src/pages/InboxPage.reminders.test.tsx:122 |
| 550 | FR-01.76 | 1982 | B | client/src/pages/InboxPage.reminders.details.test.tsx:72<br>client/src/pages/InboxPage.reminders.details.test.tsx:93 |
| 551 | FR-01.76 | 1983 | B | client/src/pages/InboxPage.reminders.details.test.tsx:119<br>client/src/pages/InboxPage.reminders.details.test.tsx:128<br>client/src/pages/inbox/ReminderBanners.test.tsx:15 |
| 552 | FR-01.76 | 1984 | B | client/src/pages/InboxPage.newReminder.test.tsx:95<br>client/src/pages/InboxPage.newReminder.test.tsx:123<br>client/e2e/flows/inbox-reminders-real-cli.spec.ts:28 (not in CI) |
| 553 | FR-01.76 | 1985 | B | client/src/pages/inbox/reminderProblems.test.ts:81<br>client/e2e/flows/inbox-reminders-followups.spec.ts:105 (not in CI)<br>client/src/components/sidebar/InboxBadge.test.tsx:27 |
| 554 | FR-01.76 | 1986 | B | client/e2e/flows/inbox-reminders-followups.spec.ts:84 (not in CI)<br>client/src/pages/inbox/useReminderActions.openTriage.test.tsx:32 |
| 555 | FR-01.76 | 1987 | B | server/src/core/reminder-contract.test.ts:96 |
| 556 | FR-01.77 | 1991 | B | client/e2e/flows/reminder-mail-settings.spec.ts:79 (not in CI)<br>client/src/components/settings/ReminderMailCard.test.tsx:39<br>server/src/core/reminder-mail/settings-timer.test.ts:32 |
| 557 | FR-01.77 | 1992 | B | server/src/core/reminder-mail/service.test.ts:234<br>server/src/core/reminder-mail/service.test.ts:191<br>server/src/core/reminder-mail/settings-timer.test.ts:193 |
| 558 | FR-01.77 | 1993 | B | server/src/core/reminder-mail/transport.integration.test.ts:35<br>server/src/core/reminder-mail/compose.test.ts:69<br>server/src/core/reminder-mail/compose.test.ts:102 |
| 559 | FR-01.77 | 1994 | B | server/src/core/reminder-mail/service.test.ts:167<br>server/src/core/reminder-mail/settings-timer.test.ts:109<br>client/src/components/settings/ReminderMailCard.test.tsx:70 |
| 560 | FR-01.77 | 1995 | B | server/src/core/reminder-mail/service.test.ts:95<br>client/e2e/flows/reminder-mail-settings.spec.ts:139 (not in CI) |
| 561 | FR-01.78 | 1999 | B | server/src/external/tasks/wake-create.test.ts:27 |
| 562 | FR-01.78 | 2000 | B | server/src/external/tasks/wake-create.test.ts:76<br>server/src/external/tasks/wake-create.test.ts:99 |
| 563 | FR-01.78 | 2001 | B | server/src/external/assistant-start/start-route.wake.test.ts:24<br>client/src/components/org/assistant/AssistantWakeNow.test.tsx:36<br>client/e2e/flows/111-wake-doing-now.spec.ts:38 (not in CI) |
| 564 | FR-01.78 | 2002 | B | server/src/external/assistant-start/wake-close.test.ts:42<br>server/src/external/assistant-start/wake-close.test.ts:114<br>server/src/external/tasks/wake-create.test.ts:182 |
| 565 | FR-01.78 | 2003 | B | server/src/external/assistant-start/wake-close.test.ts:140<br>server/src/external/assistant-start/start-caller.test.ts:36 |
| 566 | FR-01.78 | 2004 | B | client/src/lib/wakeTasks.test.ts:24<br>client/src/components/org/assistant/AssistantWakeNow.test.tsx:36<br>server/src/external/tasks/wake-create.prune.test.ts:59 |
| 567 | FR-01.78 | 2005 | B | server/src/types/leadwright-vendor-revision.test.ts:33<br>server/src/types/leadwright-vendor-revision.test.ts:45 (conditional) |
| 568 | FR-01.79 | 2009 | B | server/src/external/assistant-answer/answer-route.items.test.ts:76<br>server/src/external/assistant-answer/answer-route.items.test.ts:98 |
| 569 | FR-01.79 | 2010 | B | server/src/external/assistant-answer/answer-route.items.test.ts:132<br>server/src/external/assistant-answer/answer-route.items.test.ts:181 |
| 570 | FR-01.79 | 2011 | B | client/src/components/assistant-items/assistantItemModel.wu5.test.tsx:24<br>server/src/routes/__tests__/org-approvals.rev.test.ts:75<br>server/src/routes/__tests__/org-approvals.rev.test.ts:99 |
| 571 | FR-01.79 | 2012 | B | client/src/components/assistant-items/assistantItemModel.wu5.test.tsx:81<br>client/src/components/assistant-items/assistantItemModel.wu5.test.tsx:47<br>server/src/routes/__tests__/org-watch.items.test.ts:61 |
| 572 | FR-01.79 | 2013 | B | server/src/routes/__tests__/org-approvals.rev.test.ts:118<br>server/src/routes/__tests__/org-approvals.rev.test.ts:134<br>server/src/external/tasks/wake-create.test.ts:137 |
| 573 | FR-01.80 | 2017 | B | server/src/routes/__tests__/org-assistant.test.ts:72<br>server/src/external/org/trust-run.test.ts:16<br>client/src/components/org/assistant/AssistantApprovedRun.test.tsx:60 |
| 574 | FR-01.80 | 2018 | B | client/src/components/org/assistant/AssistantApprovedRun.test.tsx:69 |
| 575 | FR-01.81 | 2022 | B | client/src/components/org/assistant/AssistantSkillMd.test.tsx:22<br>client/e2e/flows/assistant-skill-md.spec.ts:111 (not in CI)<br>client/src/components/org/assistant/AssistantSkillMd.test.tsx:127 |
| 576 | FR-01.81 | 2023 | B | client/src/components/org/assistant/AssistantSkillMd.test.tsx:106<br>client/e2e/flows/assistant-skill-md.spec.ts:111 (not in CI)<br>server/src/routes/__tests__/org-skill-write.test.ts:118 |
| 577 | FR-01.81 | 2024 | B | client/src/components/org/assistant/AssistantSkillMd.test.tsx:127<br>client/e2e/flows/assistant-skill-md.spec.ts:135 (not in CI) |
| 578 | FR-01.81 | 2025 | B | client/src/components/org/assistant/AssistantSkillMd.test.tsx:226 |
| 579 | FR-01.82 | 2029 | B | server/src/external/assistant-work/route.test.ts:41<br>server/src/external/assistant-work/composed.test.ts:59 |
| 580 | FR-01.82 | 2030 | B | server/src/external/assistant-work/route-targets.test.ts:52<br>server/src/external/assistant-work/route.test.ts:132 |
| 581 | FR-01.82 | 2031 | B | server/src/external/assistant-work/route-once.test.ts:25<br>server/src/external/assistant-work/route-once.test.ts:154 |
| 582 | FR-01.82 | 2032 | B | server/src/external/assistant-work/route-targets.test.ts:118<br>server/src/external/assistant-work/route-targets.test.ts:157 |
| 583 | FR-01.82 | 2033 | B | server/src/external/assistant-work/composed.test.ts:87<br>client/e2e/flows/assistant-work-ui.spec.ts:56 (not in CI) |
| 584 | FR-01.82 | 2034 | B | server/src/routes/__tests__/org-work-proposal.test.ts:38<br>server/src/routes/__tests__/org-work-proposal.test.ts:57 |
| 585 | FR-01.82 | 2035 | B | client/src/components/external/workSession.ui.test.tsx:78<br>client/src/components/external/workSession.ui.test.tsx:120<br>client/e2e/flows/assistant-work-ui.spec.ts:56 (not in CI) |
| 586 | FR-01.82 | 2036 | B | client/src/components/external/workSession.ui.test.tsx:154<br>client/src/components/external/workSession.ui.test.tsx:170<br>server/src/external/assistant-work/session-view.test.ts:40 |
| 587 | FR-01.82 | 2037 | B | server/src/external/assistant-work/session-view.test.ts:35<br>client/src/components/external/workSession.ui.test.tsx:193<br>server/src/external/assistant-work/session-view.test.ts:96 |
| 588 | FR-01.82 | 2038 | B | client/src/components/assistant-items/workProposal.test.tsx:57<br>client/src/components/assistant-items/workProposal.test.tsx:72<br>client/e2e/flows/assistant-work-ui.spec.ts:134 (not in CI) |
| 589 | FR-01.27 | 531 | B | client/src/components/settings/ActionsConfigCard.test.tsx:105<br>client/src/components/settings/ActionsConfigCard.test.tsx:113<br>client/src/components/settings/ActionsConfigRow.test.tsx:81 |
| 590 | FR-01.27 | 532 | B | client/src/components/settings/ActionsConfigCard.test.tsx:150<br>server/src/external/actions-upload.test.ts:381 (no claim) |
| 591 | FR-01.27 | 533 | B | client/src/components/settings/ActionsConfigCard.test.tsx:192<br>server/src/external/actions-upload.test.ts:262 (no claim) |
| 592 | FR-01.27 | 534 | B | client/src/components/settings/ActionsConfigCard.test.tsx:221 |
| 593 | FR-01.27 | 535 | B | server/src/external/actions/__tests__/routes.test.ts:107 (no claim) |
| 594 | FR-01.35 | 955 | B | server/src/external/file-write-route.test.ts:121 |
| 595 | FR-01.35 | 957 | B | server/src/external/file-write-route.test.ts:121 |
| 596 | FR-01.43 | 1059 | N | - |
| 597 | FR-01.66 | 1145 | S | - |

## Every test file and its class

A tagged test is `bound`; the untagged tests of a file share the class in the last column (`-` = none left). Python tests are classed per file.

| file | tests | bound | class of the rest |
|---|---|---|---|
| bootstrapper/test/bin-main-guard.test.mjs | 6 | 0 | uncertain |
| bootstrapper/test/bin.test.mjs | 18 | 0 | uncertain |
| bootstrapper/test/cache-sync.test.mjs | 9 | 0 | gate_or_hook |
| bootstrapper/test/changelog-manifest-config.test.mjs | 8 | 0 | uncertain |
| bootstrapper/test/claude-cli.test.mjs | 4 | 0 | candidate |
| bootstrapper/test/dep-drift.test.mjs | 5 | 0 | uncertain |
| bootstrapper/test/guards.test.mjs | 4 | 0 | uncertain |
| bootstrapper/test/hono-cve-floor.test.mjs | 1 | 1 | - |
| bootstrapper/test/marketplace-contract-probe.test.mjs | 17 | 0 | candidate |
| bootstrapper/test/marketplace-contract-rules.test.mjs | 18 | 0 | candidate |
| bootstrapper/test/marketplace-contract.test.mjs | 3 | 0 | candidate |
| bootstrapper/test/packaging.test.mjs | 9 | 3 | uncertain |
| bootstrapper/test/plugins.test.mjs | 18 | 0 | candidate |
| bootstrapper/test/preflight.test.mjs | 27 | 0 | candidate |
| bootstrapper/test/server.test.mjs | 55 | 0 | uncertain |
| bootstrapper/test/util.test.mjs | 19 | 0 | candidate |
| bootstrapper/test/version-check.test.mjs | 5 | 0 | candidate |
| bootstrapper/test/win32-spawn.resolve.test.mjs | 15 | 0 | uncertain |
| bootstrapper/test/win32-spawn.test.mjs | 16 | 0 | candidate |
| bootstrapper/test/ws-cve-floor.test.mjs | 3 | 3 | - |
| client/build/delivery.test.ts | 16 | 16 | - |
| client/build/promote.failures.test.ts | 13 | 13 | - |
| client/build/promote.test.ts | 11 | 11 | - |
| client/build/staging.test.ts | 3 | 3 | - |
| client/e2e/flows/01-board-navigation.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/02-inbox.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/03-projects.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/04-settings.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/100-design-gate-review.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/101-first-contact-hero.spec.ts | 3 | 3 | - |
| client/e2e/flows/103-transcript-cursor-single-walk.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/104-terminal-reader-scroll-copy.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/105-org-audit-timeline.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/105-terminal-replay-teardown-and-reopen-reconnect.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/106-new-assistant-wizard.spec.ts | 2 | 2 | - |
| client/e2e/flows/106-terminal-file-links.spec.ts | 7 | 7 | - |
| client/e2e/flows/107-central-data-default.spec.ts | 2 | 2 | - |
| client/e2e/flows/107-custom-stack-profiles.spec.ts | 2 | 2 | - |
| client/e2e/flows/108-custom-profile-preview-and-adopt.spec.ts | 4 | 4 | - |
| client/e2e/flows/108-reminders-bridge.spec.ts | 1 | 1 | - |
| client/e2e/flows/108-standalone-view.spec.ts | 1 | 1 | - |
| client/e2e/flows/109-terminal-wrapped-file-links.spec.ts | 3 | 3 | - |
| client/e2e/flows/110-action-boolean-default-checked.spec.ts | 3 | 3 | - |
| client/e2e/flows/111-wake-doing-now.spec.ts | 2 | 2 | - |
| client/e2e/flows/112-touch-foundations.spec.ts | 12 | 12 | - |
| client/e2e/flows/113-mobile-shell.spec.ts | 12 | 12 | - |
| client/e2e/flows/114-org-ui-fixes.spec.ts | 7 | 7 | - |
| client/e2e/flows/115-top-bar.spec.ts | 4 | 4 | - |
| client/e2e/flows/116-board-phone.spec.ts | 21 | 21 | - |
| client/e2e/flows/116b-board-touch-sizes.spec.ts | 5 | 5 | - |
| client/e2e/flows/117-board-desk.spec.ts | 14 | 14 | - |
| client/e2e/flows/117-settings-diag-more.spec.ts | 17 | 17 | - |
| client/e2e/flows/117-task-detail-app.spec.ts | 12 | 12 | - |
| client/e2e/flows/117b-task-detail-rotation.spec.ts | 3 | 3 | - |
| client/e2e/flows/118-inbox-devices.spec.ts | 6 | 6 | - |
| client/e2e/flows/118-md-editor-phone.spec.ts | 11 | 11 | - |
| client/e2e/flows/118b-inbox-touch-type.spec.ts | 9 | 9 | - |
| client/e2e/flows/118b-md-editor-discard.spec.ts | 8 | 8 | - |
| client/e2e/flows/119-org-devices.spec.ts | 10 | 10 | - |
| client/e2e/flows/30-launch-copy.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/33-inbox-pending.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/34-browser-refresh.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/35-no-chat-panel.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/36-rename-title.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/36b-clipboard-name.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/38-jsonl-missing-transition.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/41-delete-active-task.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/43-launch-button-variants.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/45-two-tab-rename-race.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/46-rename-while-polling.spec.ts | 1 | 1 | - |
| client/e2e/flows/48-tricky-char-titles.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/49-project-filter.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/50-new-task-modal.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/55-three-pane-layout.spec.ts | 2 | 2 | - |
| client/e2e/flows/62-schema-migration.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/70-a-taskboard-save-launch.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/70-b-dropdown-modes.spec.ts | 3 | 1 | uncertain |
| client/e2e/flows/70-d-task-detail-three-pane.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/70-f-regression-invariants.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/70-g-schema-persistence.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/70-h-actions-endpoint.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/70-i-tree-file-routes.spec.ts | 5 | 0 | uncertain |
| client/e2e/flows/70-j-media-route.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/72-multi-session-run-orchestrator.spec.ts | 3 | 3 | - |
| client/e2e/flows/73-embedded-terminal.spec.ts | 10 | 0 | uncertain |
| client/e2e/flows/74-auto-launch-disk-persistence.spec.ts | 7 | 1 | uncertain |
| client/e2e/flows/75-launch-matrix-and-session-persistence.spec.ts | 9 | 0 | uncertain |
| client/e2e/flows/76-autolaunch-reader-writer-race.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/76-intent-launcher-front-door.spec.ts | 5 | 5 | - |
| client/e2e/flows/77-terminal-reconnect-after-outage.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/78-reattach-under-pty-load.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/78-terminal-wake-reconnect.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/79-v0.8.2-polish-smoke.spec.ts | 5 | 0 | uncertain |
| client/e2e/flows/80-tablet-responsive.spec.ts | 12 | 12 | - |
| client/e2e/flows/80b-tablet-responsive-desktop.spec.ts | 7 | 7 | - |
| client/e2e/flows/81-project-actions-config.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/81-v0.8.5-terminal-fixes-smoke.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/82-campaign-launch-states.spec.ts | 3 | 3 | - |
| client/e2e/flows/82-v0.8.6-terminal-reattach-smoke.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/83-v0.8.7-scrollback-hygiene.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/84-v0.8.8-newplain-resume-fresh-launch.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/85-v0.8.9-replay-pushdown-to-scrollback.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/88-terminal-tab-autofocus.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/90-all-projects-create-cascade.spec.ts | 1 | 1 | - |
| client/e2e/flows/90-phone-responsive.spec.ts | 10 | 10 | - |
| client/e2e/flows/90b-phone-new-task-touch-safety.spec.ts | 3 | 1 | uncertain |
| client/e2e/flows/90c-phone-up-band-guard.spec.ts | 1 | 1 | - |
| client/e2e/flows/91-terminal-repaint-on-refocus.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/91-terminal-ws-refocus-liveness.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/91-transcript-positional-tail.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/92-terminal-reflow-repaint.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/93-replay-width-mismatch.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/93-terminal-renderer-toggle.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/94-webgl-atlas-repaint.spec.ts | 2 | 2 | - |
| client/e2e/flows/95-compliance-grade.spec.ts | 2 | 2 | - |
| client/e2e/flows/95-terminal-appearance.spec.ts | 2 | 2 | - |
| client/e2e/flows/96-board-list-sort.spec.ts | 1 | 1 | - |
| client/e2e/flows/96-terminal-post-replay-redraw.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/97-diagnostics-real-cli-probe.spec.ts | 1 | 1 | - |
| client/e2e/flows/97-single-session-master-launch.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/97-terminal-drop-resync.spec.ts | 2 | 2 | - |
| client/e2e/flows/97-terminal-interaction-revive.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/97-terminal-keyboard-image-paste.spec.ts | 1 | 1 | - |
| client/e2e/flows/97-terminal-preview-banner-height-cap.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/98-diagnostics-versions.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/98-sidebar-collapse-persist.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/98-single-session-board.spec.ts | 4 | 4 | - |
| client/e2e/flows/99-single-session-cross-surface-capstone.spec.ts | 2 | 2 | - |
| client/e2e/flows/A11-mission-record-rail.spec.ts | 4 | 4 | - |
| client/e2e/flows/A12-mission-operation.spec.ts | 3 | 3 | - |
| client/e2e/flows/A13-mission-shell.spec.ts | 5 | 5 | - |
| client/e2e/flows/A16-ships-log.spec.ts | 3 | 3 | - |
| client/e2e/flows/A16b-shipslog-documents-panel.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/A16c-shipslog-intent-view.spec.ts | 2 | 2 | - |
| client/e2e/flows/A20-mobile-visual-fixes.spec.ts | 6 | 2 | uncertain |
| client/e2e/flows/C5-embedded-terminal-split-smoke.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/E1-events-drop-files.spec.ts | 2 | 2 | - |
| client/e2e/flows/M3-mission-info-sidebar.spec.ts | 6 | 6 | - |
| client/e2e/flows/M4-mission-agents-window.spec.ts | 1 | 1 | - |
| client/e2e/flows/M5-mission-desktop-chat.spec.ts | 1 | 1 | - |
| client/e2e/flows/V1-mission-chat-readability.spec.ts | 1 | 1 | - |
| client/e2e/flows/V10-mission-viewer-routing-compaction-cap.spec.ts | 3 | 3 | - |
| client/e2e/flows/V10-mission-visual-polish.spec.ts | 3 | 3 | - |
| client/e2e/flows/V11-mission-links-viewer-probe.spec.ts | 6 | 6 | - |
| client/e2e/flows/V12-info-sidebar-no-overflow.spec.ts | 2 | 2 | - |
| client/e2e/flows/V2-mission-handback-result-subrunner.spec.ts | 1 | 1 | - |
| client/e2e/flows/V5-flat-file-tree-context-menu.spec.ts | 2 | 2 | - |
| client/e2e/flows/V6-info-sidebar-file-chips.spec.ts | 6 | 6 | - |
| client/e2e/flows/V8-files-terminal-shared-ui.spec.ts | 2 | 2 | - |
| client/e2e/flows/V9-mobile-a11y-guards.spec.ts | 3 | 3 | - |
| client/e2e/flows/_v0-9-6-live-pty-multitab-probe.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/approvals-trust.spec.ts | 3 | 3 | - |
| client/e2e/flows/assistant-answer-mission-line.spec.ts | 1 | 1 | - |
| client/e2e/flows/assistant-edit.spec.ts | 3 | 3 | - |
| client/e2e/flows/assistant-item-actions.spec.ts | 3 | 3 | - |
| client/e2e/flows/assistant-messages.spec.ts | 3 | 3 | - |
| client/e2e/flows/assistant-page.spec.ts | 4 | 4 | - |
| client/e2e/flows/assistant-session-interrupted.spec.ts | 2 | 2 | - |
| client/e2e/flows/assistant-skill-md.spec.ts | 4 | 4 | - |
| client/e2e/flows/assistant-watcher-items.spec.ts | 5 | 5 | - |
| client/e2e/flows/assistant-work-ui.spec.ts | 2 | 2 | - |
| client/e2e/flows/board-dnd-status-decouple.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/board-fixture-partial-failure.spec.ts | 3 | 3 | - |
| client/e2e/flows/board-task-state-search-tags.spec.ts | 4 | 4 | - |
| client/e2e/flows/board-toolbar-equal-height.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-attached-run-guard.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-autonomous-launch.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-board-live-progress.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-dag-view.spec.ts | 3 | 3 | - |
| client/e2e/flows/campaign-dismiss.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-events-projection.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-lane-collapse.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-runtime-picker.spec.ts | 2 | 2 | - |
| client/e2e/flows/campaign-status-filter.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-step-launch.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaign-worktree-state.spec.ts | 1 | 1 | - |
| client/e2e/flows/campaigns-board-lane.spec.ts | 1 | 1 | - |
| client/e2e/flows/claim-chip-filter.spec.ts | 3 | 2 | uncertain |
| client/e2e/flows/codextender-integration.spec.ts | 3 | 1 | uncertain |
| client/e2e/flows/command-palette-keyboard.spec.ts | 3 | 3 | - |
| client/e2e/flows/config-new-place.spec.ts | 1 | 1 | - |
| client/e2e/flows/create-cta-parity.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/delivery-performance.spec.ts | 10 | 10 | - |
| client/e2e/flows/diagnostics-launchers-removed.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/edit-task-dialog.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/files-terminal-three-card.spec.ts | 1 | 1 | - |
| client/e2e/flows/fix-pty-reused-prewarm-race-smoke.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/fold-learnings.spec.ts | 3 | 3 | - |
| client/e2e/flows/grade-pill-legibility.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/inbox-awaiting-user.spec.ts | 2 | 2 | - |
| client/e2e/flows/inbox-lead-question-discuss-terminal.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-markdown-render.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-phase-gate.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-reminders-followups.spec.ts | 3 | 3 | - |
| client/e2e/flows/inbox-reminders-real-cli.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-reminders.spec.ts | 4 | 4 | - |
| client/e2e/flows/inbox-terminal-fallback.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-terminal-prompts.spec.ts | 1 | 1 | - |
| client/e2e/flows/inbox-triage-look.spec.ts | 9 | 9 | - |
| client/e2e/flows/iterate-2026-05-13-dynamic-stack-profiles.spec.ts | 2 | 2 | - |
| client/e2e/flows/iterate-2026-05-17-resume-guard-survives-reload.spec.ts | 2 | 2 | - |
| client/e2e/flows/lead-board-surface.spec.ts | 4 | 2 | uncertain |
| client/e2e/flows/lead-fields-tag-filter.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/lead-inventory-page.spec.ts | 2 | 1 | uncertain |
| client/e2e/flows/leadwright-gate-org-presence.spec.ts | 3 | 3 | - |
| client/e2e/flows/list-load-error-state.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/markdown-editor.spec.ts | 7 | 7 | - |
| client/e2e/flows/md-editor-elements.spec.ts | 1 | 1 | - |
| client/e2e/flows/md-editor-table-editing.spec.ts | 2 | 2 | - |
| client/e2e/flows/md-editor-untouched-blocks.spec.ts | 1 | 1 | - |
| client/e2e/flows/mermaid-large-diagram-natural-size.spec.ts | 1 | 1 | - |
| client/e2e/flows/mermaid-real-render.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/mission-artifacts-s1.spec.ts | 4 | 4 | - |
| client/e2e/flows/mission-artifacts-s2-ac-coverage.spec.ts | 2 | 2 | - |
| client/e2e/flows/mission-artifacts-s2.spec.ts | 6 | 6 | - |
| client/e2e/flows/mission-artifacts-s3-tab-hide.spec.ts | 3 | 3 | - |
| client/e2e/flows/mission-artifacts-s3.spec.ts | 7 | 7 | - |
| client/e2e/flows/mission-artifacts-s4.spec.ts | 2 | 2 | - |
| client/e2e/flows/mission-decisions-drops.spec.ts | 6 | 6 | - |
| client/e2e/flows/mission-feed-content.spec.ts | 3 | 3 | - |
| client/e2e/flows/mission-feed-explanation.spec.ts | 1 | 1 | - |
| client/e2e/flows/mission-feed-transcript-fidelity.spec.ts | 5 | 5 | - |
| client/e2e/flows/mission-live-jsonl.spec.ts | 3 | 3 | - |
| client/e2e/flows/mission-recovery-schedule.spec.ts | 2 | 2 | - |
| client/e2e/flows/mission-run-identity-recovery.spec.ts | 4 | 4 | - |
| client/e2e/flows/mission-subrunner.spec.ts | 1 | 1 | - |
| client/e2e/flows/mission-tests-skipped-gate.spec.ts | 1 | 1 | - |
| client/e2e/flows/mission-viewer-scroll-popout.spec.ts | 1 | 1 | - |
| client/e2e/flows/mobile-taskdetail-polish.spec.ts | 5 | 5 | - |
| client/e2e/flows/mobile-triage-form-layout.spec.ts | 3 | 3 | - |
| client/e2e/flows/mobile-triage-spacing-filters.spec.ts | 4 | 4 | - |
| client/e2e/flows/mobile-work-mode-mission.spec.ts | 1 | 1 | - |
| client/e2e/flows/mobile-work-mode.spec.ts | 1 | 1 | - |
| client/e2e/flows/model-tier-defaults.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/move-to-backlog.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-chart-archived.spec.ts | 3 | 3 | - |
| client/e2e/flows/org-page.decisions-proposed-closeout.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed-daemon.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed-edit.spec.ts | 2 | 2 | - |
| client/e2e/flows/org-page.decisions-proposed-entry-view.spec.ts | 2 | 2 | - |
| client/e2e/flows/org-page.decisions-proposed-evidence-forms.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed-evidence-quote.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed-hardening.spec.ts | 3 | 3 | - |
| client/e2e/flows/org-page.decisions-proposed-record-evidence.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed-reject.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.decisions-proposed.spec.ts | 2 | 2 | - |
| client/e2e/flows/org-page.decisions-rejected.spec.ts | 1 | 1 | - |
| client/e2e/flows/org-page.register.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/org-page.spec.ts | 6 | 6 | - |
| client/e2e/flows/project-delete-cascade.spec.ts | 1 | 1 | - |
| client/e2e/flows/projects-gallery.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/readiness-calm-and-empty-state.spec.ts | 3 | 3 | - |
| client/e2e/flows/reduced-motion-final-state.spec.ts | 2 | 2 | - |
| client/e2e/flows/reminder-mail-settings.spec.ts | 2 | 2 | - |
| client/e2e/flows/reopen-done-task.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/runtime-availability-badge-gate.spec.ts | 2 | 2 | - |
| client/e2e/flows/runtime-toggle-codex.spec.ts | 2 | 2 | - |
| client/e2e/flows/smartviewer-code-wrap.spec.ts | 2 | 2 | - |
| client/e2e/flows/smartviewer-crossfile-nav.spec.ts | 2 | 1 | uncertain |
| client/e2e/flows/smartviewer-document-render.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/smartviewer-html-anchor-nav.spec.ts | 2 | 2 | - |
| client/e2e/flows/smartviewer-html-assets.spec.ts | 3 | 3 | - |
| client/e2e/flows/smartviewer-html-render.spec.ts | 2 | 2 | - |
| client/e2e/flows/smartviewer-md-relative-images.spec.ts | 1 | 1 | - |
| client/e2e/flows/smartviewer-popout-modal.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/standalone-doors-and-settings.spec.ts | 4 | 4 | - |
| client/e2e/flows/start-campaign-action.spec.ts | 1 | 1 | - |
| client/e2e/flows/tablet-mobile-polish.spec.ts | 5 | 5 | - |
| client/e2e/flows/terminal-byte-path-guard.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/terminal-copy-paste.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/terminal-heartbeat-keepalive.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/terminal-osc52.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/terminal-rightclick-mouse.spec.ts | 1 | 1 | - |
| client/e2e/flows/terminal-title-wrap-size-sync.spec.ts | 1 | 0 | gate_or_hook |
| client/e2e/flows/title-bar-full-bleed.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/triage-amend.spec.ts | 2 | 2 | - |
| client/e2e/flows/triage-behind-alert.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-card-block-display.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-deferred-envelope.spec.ts | 2 | 2 | - |
| client/e2e/flows/triage-file-viewer.spec.ts | 5 | 5 | - |
| client/e2e/flows/triage-fix-now-more-options-clip.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-fix-now.spec.ts | 2 | 2 | - |
| client/e2e/flows/triage-fixnow-task.spec.ts | 3 | 3 | - |
| client/e2e/flows/triage-header-restyle.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/triage-lanes-rows.spec.ts | 3 | 3 | - |
| client/e2e/flows/triage-pending-delivery.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-polish-r3.spec.ts | 5 | 5 | - |
| client/e2e/flows/triage-project-filter-independent.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-record-boundary-recovery.spec.ts | 1 | 1 | - |
| client/e2e/flows/triage-redesign.spec.ts | 6 | 6 | - |
| client/e2e/flows/triage-restyle.spec.ts | 3 | 3 | - |
| client/e2e/flows/triage-tab.spec.ts | 3 | 3 | - |
| client/e2e/flows/v0-9-2-embedded-terminal-mount-races.spec.ts | 2 | 0 | uncertain |
| client/e2e/flows/v0-9-3-resume-state-machine.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/v0-9-5-replay-snapshot-envelope.spec.ts | 6 | 0 | uncertain |
| client/e2e/flows/v0-9-5-task-type-matrix.spec.ts | 4 | 0 | uncertain |
| client/e2e/flows/v0-9-6-disk-snapshot-replay.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/v0-9-6-live-pty-matrix.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/v0-9-6-live-pty-replay.spec.ts | 1 | 0 | uncertain |
| client/e2e/flows/v091-tailscale-ws.spec.ts | 3 | 0 | uncertain |
| client/e2e/flows/weather-deck-flip-reset.spec.ts | 2 | 2 | - |
| client/e2e/flows/wizard-plan-card-legibility.spec.ts | 1 | 0 | uncertain |
| client/e2e/quarantine/v0-9-3-ac2-resume-cta-visibility.spec.ts | 1 | 0 | uncertain |
| client/e2e/smoke/00-core-surfaces.spec.ts | 4 | 0 | uncertain |
| client/e2e/visual/00-manifest-guard.spec.ts | 5 | 0 | gate_or_hook |
| client/e2e/visual/01-board.spec.ts | 1 | 0 | uncertain |
| client/e2e/visual/02-task-detail.spec.ts | 3 | 3 | - |
| client/e2e/visual/03-shell-routes.spec.ts | 0 | 0 | uncertain |
| client/e2e/visual/04-chrome-a05.spec.ts | 4 | 0 | uncertain |
| client/e2e/visual/05-wizard.spec.ts | 1 | 1 | - |
| client/e2e/visual/06-design-gate.spec.ts | 1 | 0 | uncertain |
| client/e2e/visual/07-ships-log.spec.ts | 1 | 0 | uncertain |
| client/e2e/visual/08-launch-states.spec.ts | 2 | 2 | - |
| client/e2e/visual/09-inbox-populated.spec.ts | 1 | 1 | - |
| client/e2e/visual/10-command-palette.spec.ts | 1 | 1 | - |
| client/e2e/visual/11-first-contact.spec.ts | 1 | 1 | - |
| client/e2e/visual/12-inbox-reminders.spec.ts | 1 | 1 | - |
| client/src/App.test.tsx | 1 | 0 | module_anchored |
| client/src/components/assistant-items/AssistantItemActions.test.tsx | 12 | 12 | - |
| client/src/components/assistant-items/assistant-item-actions-no-writepath.test.ts | 2 | 2 | - |
| client/src/components/assistant-items/assistantItemModel.test.ts | 7 | 7 | - |
| client/src/components/assistant-items/assistantItemModel.wu5.test.tsx | 6 | 6 | - |
| client/src/components/assistant-items/workProposal.test.tsx | 3 | 3 | - |
| client/src/components/command/CommandCenter.test.tsx | 4 | 4 | - |
| client/src/components/command/CommandPalette.sheet.test.tsx | 1 | 1 | - |
| client/src/components/command/CommandPalette.test.tsx | 9 | 9 | - |
| client/src/components/command/ShortcutsSheet.test.tsx | 3 | 3 | - |
| client/src/components/common/DomainSelect.test.tsx | 6 | 0 | module_anchored |
| client/src/components/common/FormDialog.test.tsx | 4 | 4 | - |
| client/src/components/common/LazyPart.test.tsx | 2 | 2 | - |
| client/src/components/common/ListLoadErrorState.test.tsx | 3 | 3 | - |
| client/src/components/common/ModalScrollBody.test.tsx | 3 | 0 | module_anchored |
| client/src/components/common/ModeBadge.test.tsx | 5 | 0 | candidate |
| client/src/components/common/PageHead.test.tsx | 4 | 0 | module_anchored |
| client/src/components/common/RouteError.test.tsx | 4 | 4 | - |
| client/src/components/common/RouteFallback.test.tsx | 2 | 2 | - |
| client/src/components/common/SceneBackdrop.test.tsx | 5 | 5 | - |
| client/src/components/common/SegmentedControl.test.tsx | 3 | 3 | - |
| client/src/components/common/Sheet.test.tsx | 6 | 6 | - |
| client/src/components/common/TagChipsInput.test.tsx | 5 | 5 | - |
| client/src/components/common/ToastRegion.test.tsx | 3 | 3 | - |
| client/src/components/common/detailSelection.test.tsx | 1 | 1 | - |
| client/src/components/common/useSwipe.test.tsx | 9 | 9 | - |
| client/src/components/compliance/ComplianceDetailModal.test.tsx | 4 | 4 | - |
| client/src/components/compliance/ComplianceGradeBadge.test.tsx | 7 | 7 | - |
| client/src/components/external/AttachmentCard.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/BoardLanes.test.tsx | 5 | 5 | - |
| client/src/components/external/BoardStatusFilter.test.tsx | 4 | 4 | - |
| client/src/components/external/BubbleTranscript.migrated-e2e-lifecycle.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript.migrated-e2e.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript.test.tsx | 57 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/AnsiText.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/MarkdownChunk.memo.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/MarkdownChunk.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/PrLinkCard.test.tsx | 7 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/StopHookCard.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/ToolOutputBlock.test.tsx | 8 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/TranscriptRow.test.tsx | 11 | 0 | module_anchored |
| client/src/components/external/BubbleTranscript/useTranscriptScroll.test.ts | 5 | 0 | module_anchored |
| client/src/components/external/CampaignAutonomousLaunchButton.test.tsx | 14 | 2 | module_anchored |
| client/src/components/external/CampaignDagSteps.test.tsx | 15 | 5 | module_anchored |
| client/src/components/external/CampaignDismissButton.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/CampaignLaneCard.test.tsx | 16 | 16 | - |
| client/src/components/external/CampaignLaunchDialog.test.tsx | 5 | 5 | - |
| client/src/components/external/CampaignStartButton.test.tsx | 5 | 5 | - |
| client/src/components/external/CampaignStepLaunchButton.test.tsx | 14 | 0 | module_anchored |
| client/src/components/external/CampaignStrip.test.tsx | 3 | 3 | - |
| client/src/components/external/CampaignStripAction.test.tsx | 8 | 8 | - |
| client/src/components/external/CampaignStripLaunchGuard.test.tsx | 12 | 12 | - |
| client/src/components/external/CampaignsLane.test.tsx | 6 | 6 | - |
| client/src/components/external/ClaimFilterToggle.test.tsx | 5 | 5 | - |
| client/src/components/external/CommandPreviewPanel.test.tsx | 13 | 0 | module_anchored |
| client/src/components/external/ConfirmDeleteDialog.test.tsx | 1 | 1 | - |
| client/src/components/external/ContinuePipelineModal.recovery.test.tsx | 2 | 2 | - |
| client/src/components/external/ContinuePipelineModal.test.tsx | 6 | 6 | - |
| client/src/components/external/CreateControls.test.tsx | 7 | 2 | module_anchored |
| client/src/components/external/CreateMenuIntentItems.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/CreateMenuSplitButton.test.tsx | 8 | 3 | module_anchored |
| client/src/components/external/EditTaskModal.autonomy-catalog-fallback.test.tsx | 1 | 0 | module_anchored |
| client/src/components/external/EditTaskModal.codex-hints.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/EditTaskModal.runtime-availability-race.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/EditTaskModal.runtime-toggle.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/EditTaskModal.test.tsx | 20 | 1 | module_anchored |
| client/src/components/external/EditableTaskTitle.mobile.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/FileChip.probe.test.tsx | 4 | 4 | - |
| client/src/components/external/FileChip.test.tsx | 12 | 12 | - |
| client/src/components/external/FolderTree.test.tsx | 9 | 9 | - |
| client/src/components/external/FolderTreeMenu.test.tsx | 6 | 6 | - |
| client/src/components/external/HandbackCard.test.tsx | 4 | 4 | - |
| client/src/components/external/LaunchFailureNotice.test.tsx | 8 | 8 | - |
| client/src/components/external/LeadTagFilter.test.tsx | 13 | 13 | - |
| client/src/components/external/MarkdownText.test.tsx | 13 | 0 | module_anchored |
| client/src/components/external/MasterRunLaunchButton.test.tsx | 10 | 10 | - |
| client/src/components/external/MasterTaskCard.test.tsx | 25 | 0 | module_anchored |
| client/src/components/external/MockupReviewOverlay.test.tsx | 8 | 8 | - |
| client/src/components/external/NewIssueModal/LeadwrightFields.test.tsx | 4 | 4 | - |
| client/src/components/external/NewIssueModal/ModalShell.layout.test.tsx | 1 | 1 | - |
| client/src/components/external/NewIssueModal/ModalShell.test.tsx | 10 | 10 | - |
| client/src/components/external/NewIssueModal/ModelTierOverrideFields.codextender.test.tsx | 6 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/MoreOptionsDisclosure.test.tsx | 6 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewGenericModal.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewIssueModal.test.tsx | 11 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewIterateModal.codex-model.test.tsx | 6 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewIterateModal.test.tsx | 10 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewPipelineModal.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewPlainModal.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/NewTaskModal.test.tsx | 14 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/PhaseDropdown.test.tsx | 5 | 5 | - |
| client/src/components/external/NewIssueModal/SimpleFields.test.tsx | 10 | 3 | module_anchored |
| client/src/components/external/NewIssueModal/palette.test.ts | 13 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/paramHelpers.test.ts | 12 | 2 | module_anchored |
| client/src/components/external/NewIssueModal/payload-create.fixnow-link.test.tsx | 3 | 3 | - |
| client/src/components/external/NewIssueModal/payload-create.test.tsx | 8 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/payload-launch.codex-model.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/payload-launch.test.tsx | 8 | 0 | module_anchored |
| client/src/components/external/NewIssueModal/scoped-project-launch.test.tsx | 1 | 0 | module_anchored |
| client/src/components/external/ParamField.test.tsx | 19 | 0 | module_anchored |
| client/src/components/external/PhoneBoard.test.tsx | 7 | 7 | - |
| client/src/components/external/PhoneTaskList.test.tsx | 5 | 5 | - |
| client/src/components/external/PipelineLaneCard.test.tsx | 11 | 11 | - |
| client/src/components/external/PreviewButton.test.tsx | 10 | 0 | module_anchored |
| client/src/components/external/ProjectChipMenu.test.tsx | 6 | 0 | module_anchored |
| client/src/components/external/ProjectContextStrip.test.tsx | 8 | 0 | module_anchored |
| client/src/components/external/ProjectCreateCascade.test.tsx | 10 | 10 | - |
| client/src/components/external/ProjectCreatePhoneMenu.test.tsx | 6 | 5 | module_anchored |
| client/src/components/external/ProjectFilterDropdown.test.tsx | 4 | 4 | - |
| client/src/components/external/ProjectLogCard.test.tsx | 10 | 0 | module_anchored |
| client/src/components/external/RuntimeToggle.test.tsx | 7 | 1 | module_anchored |
| client/src/components/external/SingleSessionRunCard.test.tsx | 11 | 5 | module_anchored |
| client/src/components/external/SkillCard.test.tsx | 6 | 0 | module_anchored |
| client/src/components/external/SlashCommandChip.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/SmartViewer.session.test.tsx | 3 | 3 | - |
| client/src/components/external/SmartViewer.test.tsx | 15 | 12 | module_anchored |
| client/src/components/external/SmartViewer.wrap.test.tsx | 6 | 6 | - |
| client/src/components/external/SmartViewer/DocumentMarkdown.test.tsx | 17 | 4 | module_anchored |
| client/src/components/external/SmartViewer/HtmlRenderer.test.tsx | 15 | 15 | - |
| client/src/components/external/SmartViewer/MarkdownDiffView.test.tsx | 3 | 3 | - |
| client/src/components/external/SmartViewer/MarkdownEditorBanners.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/SmartViewer/MarkdownEditorModal.test.tsx | 6 | 6 | - |
| client/src/components/external/SmartViewer/MarkdownEditorPhone.test.tsx | 6 | 6 | - |
| client/src/components/external/SmartViewer/MarkdownEditorToolbar.test.tsx | 6 | 6 | - |
| client/src/components/external/SmartViewer/MarkdownRenderer.images.test.tsx | 5 | 5 | - |
| client/src/components/external/SmartViewer/MarkdownRenderer.test.tsx | 8 | 7 | module_anchored |
| client/src/components/external/SmartViewer/MermaidCodeBlockView.test.tsx | 2 | 2 | - |
| client/src/components/external/SmartViewer/MermaidRenderer.test.tsx | 9 | 3 | module_anchored |
| client/src/components/external/SmartViewer/VideoRenderer.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/SmartViewer/ViewerTabBar.test.tsx | 4 | 4 | - |
| client/src/components/external/SmartViewer/htmlAnchorNav.test.ts | 8 | 8 | - |
| client/src/components/external/SmartViewer/htmlInlineAssets.test.ts | 19 | 19 | - |
| client/src/components/external/SmartViewer/htmlInlineStyles.test.ts | 14 | 14 | - |
| client/src/components/external/SmartViewer/htmlResourceLoader.test.ts | 10 | 10 | - |
| client/src/components/external/SmartViewer/useAutoFitTableColumns.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/SmartViewer/useDocNavigation.test.ts | 9 | 5 | module_anchored |
| client/src/components/external/SmartViewer/useLineFocus.test.tsx | 1 | 1 | - |
| client/src/components/external/TaskBoardBody.test.tsx | 7 | 2 | module_anchored |
| client/src/components/external/TaskBoardColumns.dropanim.test.tsx | 1 | 0 | module_anchored |
| client/src/components/external/TaskBoardColumns.edit-dialog-typing.test.tsx | 2 | 2 | - |
| client/src/components/external/TaskBoardColumns.test.tsx | 11 | 11 | - |
| client/src/components/external/TaskBoardEmptyState.test.tsx | 4 | 4 | - |
| client/src/components/external/TaskCard.hygiene.test.tsx | 3 | 0 | module_anchored |
| client/src/components/external/TaskCard.keydown.test.tsx | 2 | 0 | module_anchored |
| client/src/components/external/TaskCard.lead.test.tsx | 8 | 8 | - |
| client/src/components/external/TaskCard.reopen.test.tsx | 3 | 0 | module_anchored |
| client/src/components/external/TaskCard.test.tsx | 25 | 5 | module_anchored |
| client/src/components/external/TaskCardActionSheet.test.tsx | 4 | 4 | - |
| client/src/components/external/TaskCardAssistantPill.test.tsx | 13 | 13 | - |
| client/src/components/external/TaskCardLeadExpander.test.tsx | 11 | 11 | - |
| client/src/components/external/TaskCardMenu.test.tsx | 7 | 0 | module_anchored |
| client/src/components/external/TaskCardSessionInterrupted.test.tsx | 2 | 2 | - |
| client/src/components/external/TaskDescriptionDisclosure.test.tsx | 7 | 0 | module_anchored |
| client/src/components/external/TaskDetailHeader.phone.test.tsx | 6 | 3 | module_anchored |
| client/src/components/external/TaskDetailHeader.test.tsx | 30 | 3 | module_anchored |
| client/src/components/external/TaskDetailHeader/HeaderMenu.test.tsx | 15 | 0 | module_anchored |
| client/src/components/external/TaskDetailHeader/LaunchCTA.test.tsx | 7 | 0 | module_anchored |
| client/src/components/external/TaskDetailHeader/ResumeCTA.test.tsx | 10 | 0 | module_anchored |
| client/src/components/external/TaskDetailHeader/StateBadge.test.tsx | 3 | 0 | module_anchored |
| client/src/components/external/TaskDetailHeader/TitleEdit.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/TaskDetailThreePane.a18.test.tsx | 7 | 0 | uncertain |
| client/src/components/external/TaskDetailThreePane.tablet.test.tsx | 9 | 9 | - |
| client/src/components/external/TaskDetailThreePane.test.tsx | 11 | 11 | - |
| client/src/components/external/TaskDetailThreePane.v8.test.tsx | 2 | 2 | - |
| client/src/components/external/TaskDialogHost.api.test.tsx | 1 | 1 | - |
| client/src/components/external/TaskDialogHost.test.tsx | 2 | 2 | - |
| client/src/components/external/TaskList.test.tsx | 10 | 1 | module_anchored |
| client/src/components/external/TaskListCard.test.tsx | 14 | 0 | module_anchored |
| client/src/components/external/TaskNotificationChip.test.tsx | 5 | 0 | module_anchored |
| client/src/components/external/ToolCard.test.tsx | 8 | 0 | module_anchored |
| client/src/components/external/WatchedByControl.placement.test.tsx | 3 | 3 | - |
| client/src/components/external/WatchedByControl.test.tsx | 10 | 10 | - |
| client/src/components/external/launchFailureSurfaces.test.tsx | 5 | 5 | - |
| client/src/components/external/mission/AgentTranscriptFeed.test.tsx | 8 | 8 | - |
| client/src/components/external/mission/AgentsDock.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/AgentsWindow.mobile.test.tsx | 3 | 3 | - |
| client/src/components/external/mission/ArtifactLink.test.tsx | 9 | 9 | - |
| client/src/components/external/mission/ArtifactPanel.test.tsx | 8 | 8 | - |
| client/src/components/external/mission/AssistantAnswerLines.test.tsx | 4 | 4 | - |
| client/src/components/external/mission/CompactionAndCap.test.tsx | 6 | 6 | - |
| client/src/components/external/mission/DesignGateCard.test.tsx | 4 | 4 | - |
| client/src/components/external/mission/DesignGateDecision.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/DesignGateGallery.test.tsx | 8 | 8 | - |
| client/src/components/external/mission/Instruments.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/MissionActivityFeed.test.tsx | 18 | 3 | module_anchored |
| client/src/components/external/mission/MissionActivityFeedCard.test.tsx | 21 | 7 | module_anchored |
| client/src/components/external/mission/MissionActivityFeedContentSafety.test.tsx | 2 | 1 | module_anchored |
| client/src/components/external/mission/MissionActivityFeedSessionStart.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/mission/MissionArtifactPanel.test.tsx | 19 | 19 | - |
| client/src/components/external/mission/MissionAskCards.test.tsx | 4 | 4 | - |
| client/src/components/external/mission/MissionBody.compact.autoscroll.test.tsx | 1 | 1 | - |
| client/src/components/external/mission/MissionBody.compact.test.tsx | 9 | 9 | - |
| client/src/components/external/mission/MissionBody.context.test.tsx | 10 | 10 | - |
| client/src/components/external/mission/MissionBody.test.tsx | 10 | 10 | - |
| client/src/components/external/mission/MissionDecisionsDetail.test.tsx | 11 | 11 | - |
| client/src/components/external/mission/MissionInfoOutputs.missing.test.tsx | 6 | 6 | - |
| client/src/components/external/mission/MissionInfoSidebar.docs.test.tsx | 3 | 3 | - |
| client/src/components/external/mission/MissionInfoSidebar.embed.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/MissionInfoSidebar.test.tsx | 19 | 19 | - |
| client/src/components/external/mission/MissionLeftPanel.test.tsx | 13 | 13 | - |
| client/src/components/external/mission/MissionLine.test.tsx | 3 | 3 | - |
| client/src/components/external/mission/MissionMetaLine.test.tsx | 4 | 1 | module_anchored |
| client/src/components/external/mission/MissionSegmented.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/MissionSlice2Details.test.tsx | 21 | 21 | - |
| client/src/components/external/mission/MissionSlice2Details.unknown-review.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/MissionSlice3Details.test.tsx | 19 | 19 | - |
| client/src/components/external/mission/MissionTabRow.test.tsx | 9 | 9 | - |
| client/src/components/external/mission/MissionTestsAcCoverage.test.tsx | 5 | 5 | - |
| client/src/components/external/mission/MissionTestsDetail.counts.test.tsx | 5 | 5 | - |
| client/src/components/external/mission/MissionTopRow.test.tsx | 9 | 9 | - |
| client/src/components/external/mission/OperationCard.test.tsx | 10 | 10 | - |
| client/src/components/external/mission/OperationLive.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/ProofSummary.motion.test.tsx | 3 | 3 | - |
| client/src/components/external/mission/ProofSummary.test.tsx | 4 | 0 | module_anchored |
| client/src/components/external/mission/RunResultCard.test.tsx | 10 | 10 | - |
| client/src/components/external/mission/SubrunnerPanel.test.tsx | 7 | 7 | - |
| client/src/components/external/mission/SubrunnerPanelHost.test.tsx | 4 | 4 | - |
| client/src/components/external/mission/VerdictBanner.test.tsx | 3 | 3 | - |
| client/src/components/external/sortParity.test.tsx | 1 | 0 | module_anchored |
| client/src/components/external/taskDetailDelete.test.tsx | 4 | 4 | - |
| client/src/components/external/taskDetailPhone.test.tsx | 17 | 17 | - |
| client/src/components/external/taskDetailRotation.test.tsx | 5 | 5 | - |
| client/src/components/external/useDoneGuard.undo.test.tsx | 6 | 6 | - |
| client/src/components/external/useSplitterKeydown.test.ts | 6 | 6 | - |
| client/src/components/external/workSession.ui.test.tsx | 13 | 13 | - |
| client/src/components/leadInventory/AuthorityPanel.test.tsx | 3 | 0 | module_anchored |
| client/src/components/leadInventory/BandChip.test.tsx | 2 | 0 | module_anchored |
| client/src/components/leadInventory/BeatList.test.tsx | 14 | 0 | module_anchored |
| client/src/components/leadInventory/NeedsYou.test.tsx | 7 | 0 | module_anchored |
| client/src/components/org/AuditLogModal.test.tsx | 6 | 0 | module_anchored |
| client/src/components/org/AuditTimelineModal.test.tsx | 8 | 0 | module_anchored |
| client/src/components/org/DecisionEntryRow.record-evidence.test.tsx | 7 | 7 | - |
| client/src/components/org/DecisionEntryRow.replaced.test.tsx | 1 | 1 | - |
| client/src/components/org/DecisionEntryRow.test.tsx | 4 | 4 | - |
| client/src/components/org/LeadCard.staleness.test.tsx | 7 | 1 | module_anchored |
| client/src/components/org/LeadCard.test.tsx | 7 | 3 | module_anchored |
| client/src/components/org/LeadCard.usage-consumed.test.tsx | 6 | 0 | module_anchored |
| client/src/components/org/LeadRegisterFinding.test.tsx | 9 | 0 | module_anchored |
| client/src/components/org/OrgArchivedList.test.tsx | 12 | 12 | - |
| client/src/components/org/OrgChart.test.tsx | 7 | 7 | - |
| client/src/components/org/OrgDecisionsProposedModal.closeout.test.tsx | 9 | 9 | - |
| client/src/components/org/OrgDecisionsProposedModal.edit.test.tsx | 9 | 9 | - |
| client/src/components/org/OrgDecisionsProposedModal.hardening.test.tsx | 10 | 10 | - |
| client/src/components/org/OrgDecisionsProposedModal.note.test.tsx | 2 | 2 | - |
| client/src/components/org/OrgDecisionsProposedModal.reject.test.tsx | 7 | 7 | - |
| client/src/components/org/OrgDecisionsProposedModal.test.tsx | 8 | 7 | module_anchored |
| client/src/components/org/OrgDocViewerModal.test.tsx | 7 | 0 | module_anchored |
| client/src/components/org/OrgSharedDocs.test.tsx | 6 | 3 | module_anchored |
| client/src/components/org/OrgThread.test.tsx | 10 | 0 | module_anchored |
| client/src/components/org/assistant/AssistantApprovedRun.test.tsx | 3 | 3 | - |
| client/src/components/org/assistant/AssistantControlFix.test.tsx | 6 | 4 | module_anchored |
| client/src/components/org/assistant/AssistantLearned.lines.test.tsx | 13 | 13 | - |
| client/src/components/org/assistant/AssistantLearned.test.tsx | 7 | 7 | - |
| client/src/components/org/assistant/AssistantMessages.test.tsx | 3 | 3 | - |
| client/src/components/org/assistant/AssistantSkillMd.test.tsx | 13 | 13 | - |
| client/src/components/org/assistant/AssistantTrust.test.tsx | 7 | 7 | - |
| client/src/components/org/assistant/AssistantWaiting.test.tsx | 5 | 5 | - |
| client/src/components/org/assistant/AssistantWakeNow.test.tsx | 2 | 2 | - |
| client/src/components/org/leadUsageDisplay.test.ts | 10 | 0 | module_anchored |
| client/src/components/settings/ActionsConfigCard.test.tsx | 8 | 8 | - |
| client/src/components/settings/ActionsConfigRow.test.tsx | 3 | 3 | - |
| client/src/components/settings/CodexSettingsCard.test.tsx | 17 | 0 | module_anchored |
| client/src/components/settings/ReminderEngineStatus.test.tsx | 2 | 2 | - |
| client/src/components/settings/ReminderMailCard.test.tsx | 9 | 9 | - |
| client/src/components/settings/StackProfilesCard.test.tsx | 3 | 3 | - |
| client/src/components/settings/TaskStatesCard.test.tsx | 4 | 4 | - |
| client/src/components/settings/TerminalSettingsCard.test.tsx | 9 | 9 | - |
| client/src/components/shell/HeaderSearch.test.tsx | 5 | 5 | - |
| client/src/components/shell/useHeaderFit.overflow.test.ts | 3 | 3 | - |
| client/src/components/shipslog/CaptainsDrawer.test.tsx | 4 | 4 | - |
| client/src/components/shipslog/IntentReportDialog.test.tsx | 5 | 5 | - |
| client/src/components/shipslog/LogEntryList.intent.test.tsx | 3 | 3 | - |
| client/src/components/shipslog/LogEntryList.test.tsx | 9 | 9 | - |
| client/src/components/shipslog/ScopedIteratePromptbox.test.tsx | 5 | 5 | - |
| client/src/components/shipslog/ShipsLogDocList.test.tsx | 5 | 0 | module_anchored |
| client/src/components/shipslog/ShipsLogDocumentsPanel.intent.test.tsx | 3 | 3 | - |
| client/src/components/shipslog/ShipsLogDocumentsPanel.test.tsx | 7 | 3 | module_anchored |
| client/src/components/shipslog/ShipsLogSpecsTabs.test.tsx | 4 | 0 | module_anchored |
| client/src/components/sidebar/InboxBadge.test.tsx | 7 | 3 | module_anchored |
| client/src/components/sidebar/SidebarNav.org-presence.test.tsx | 3 | 3 | - |
| client/src/components/sidebar/SidebarNav.standalone-view.test.tsx | 1 | 1 | - |
| client/src/components/sidebar/SidebarNav.test.tsx | 12 | 12 | - |
| client/src/components/sidebar/SidebarNavItem.test.tsx | 2 | 0 | module_anchored |
| client/src/components/sidebar/TriageBadge.test.tsx | 6 | 0 | module_anchored |
| client/src/components/terminal/EmbeddedTerminal.atlas-heal.test.tsx | 4 | 4 | - |
| client/src/components/terminal/EmbeddedTerminal.reopen-rearm.test.tsx | 2 | 0 | module_anchored |
| client/src/components/terminal/EmbeddedTerminal.reopen-reconnect.test.tsx | 5 | 0 | module_anchored |
| client/src/components/terminal/EmbeddedTerminal.test.tsx | 54 | 0 | module_anchored |
| client/src/components/terminal/TerminalBanners.test.tsx | 11 | 0 | module_anchored |
| client/src/components/terminal/TerminalKeyBar.test.tsx | 13 | 1 | module_anchored |
| client/src/components/terminal/__ws_frame_roundtrip.test.ts | 16 | 0 | uncertain |
| client/src/components/terminal/activation-repaint.test.ts | 15 | 0 | module_anchored |
| client/src/components/terminal/openTerminalLink.test.ts | 2 | 2 | - |
| client/src/components/terminal/repaint-on-settle.test.ts | 11 | 0 | module_anchored |
| client/src/components/terminal/scroll-repaint.atlas-heal.test.ts | 5 | 0 | module_anchored |
| client/src/components/terminal/scroll-repaint.test.ts | 8 | 0 | module_anchored |
| client/src/components/terminal/terminal-clipboard-handler.test.ts | 18 | 5 | module_anchored |
| client/src/components/terminal/terminal-clipboard-tap.test.ts | 6 | 6 | - |
| client/src/components/terminal/terminal-clipboard.test.ts | 24 | 24 | - |
| client/src/components/terminal/terminal-mouse-report.test.ts | 22 | 0 | module_anchored |
| client/src/components/terminal/terminal-osc52.test.ts | 16 | 0 | module_anchored |
| client/src/components/terminal/terminal-renderer.test.ts | 16 | 0 | module_anchored |
| client/src/components/terminal/terminal-theme.test.ts | 18 | 4 | module_anchored |
| client/src/components/terminal/terminalFileLinkProvider.probe.test.ts | 7 | 7 | - |
| client/src/components/terminal/terminalFileLinkProvider.test.ts | 13 | 13 | - |
| client/src/components/terminal/terminalLinkMatch.test.ts | 9 | 9 | - |
| client/src/components/terminal/terminalLogicalLine.test.ts | 13 | 13 | - |
| client/src/components/terminal/touch-scroll.alt-buffer.test.ts | 8 | 0 | module_anchored |
| client/src/components/terminal/touch-scroll.test.ts | 16 | 0 | module_anchored |
| client/src/components/terminal/useAutoLaunch.reopen-gate-reset.test.ts | 2 | 0 | module_anchored |
| client/src/components/terminal/useAutoLaunch.reopen-ptyreused.test.ts | 3 | 0 | module_anchored |
| client/src/components/terminal/useAutoLaunch.sizesync.test.ts | 4 | 0 | module_anchored |
| client/src/components/terminal/useBackpressureResync.test.ts | 9 | 0 | module_anchored |
| client/src/components/terminal/usePasteImage.test.ts | 9 | 0 | module_anchored |
| client/src/components/terminal/useReplayDrainGate.inflight-reset-race.test.tsx | 2 | 0 | module_anchored |
| client/src/components/terminal/useReplayDrainGate.overflow.test.tsx | 10 | 0 | module_anchored |
| client/src/components/terminal/useReplayDrainGate.test.tsx | 4 | 0 | module_anchored |
| client/src/components/terminal/useTerminalAppearance.test.ts | 7 | 7 | - |
| client/src/components/terminal/useTerminalBannerState.test.ts | 4 | 0 | module_anchored |
| client/src/components/terminal/useTerminalClipboard.test.ts | 3 | 0 | module_anchored |
| client/src/components/terminal/useTerminalFileLinks.test.tsx | 8 | 8 | - |
| client/src/components/terminal/useTerminalResize.atlas-heal.test.ts | 14 | 14 | - |
| client/src/components/terminal/useTerminalResize.repaint.test.ts | 18 | 0 | module_anchored |
| client/src/components/terminal/useTerminalResize.test.ts | 16 | 0 | module_anchored |
| client/src/components/terminal/useTerminalShellEffects.reconnecting.test.ts | 6 | 0 | module_anchored |
| client/src/components/terminal/useTerminalSizeSync.test.ts | 13 | 0 | module_anchored |
| client/src/components/terminal/xtermAddons.atlas.test.ts | 13 | 0 | module_anchored |
| client/src/components/terminal/xtermAddons.pins.test.ts | 5 | 0 | uncertain |
| client/src/components/terminal/xtermAddons.test.ts | 18 | 0 | module_anchored |
| client/src/components/triage/CampaignStartCta.test.tsx | 4 | 0 | module_anchored |
| client/src/components/triage/FileMentionText.test.tsx | 6 | 0 | module_anchored |
| client/src/components/triage/PendingDelivery.test.tsx | 6 | 6 | - |
| client/src/components/triage/PromoteModal.test.tsx | 7 | 7 | - |
| client/src/components/triage/TriageAmendForm.test.tsx | 13 | 0 | module_anchored |
| client/src/components/triage/TriageDetailHeader.test.tsx | 7 | 7 | - |
| client/src/components/triage/TriageDetailMeta.test.tsx | 4 | 4 | - |
| client/src/components/triage/TriageDetailModal.amend.test.tsx | 11 | 11 | - |
| client/src/components/triage/TriageDetailModal.fileViewer.test.tsx | 7 | 0 | module_anchored |
| client/src/components/triage/TriageDetailModal.layout.test.tsx | 1 | 1 | - |
| client/src/components/triage/TriageDetailModal.test.tsx | 16 | 16 | - |
| client/src/components/triage/TriageFilePanel.test.tsx | 1 | 0 | module_anchored |
| client/src/components/triage/TriageGroupList.test.tsx | 5 | 5 | - |
| client/src/components/triage/TriageItemRow.fixnow.test.tsx | 3 | 3 | - |
| client/src/components/triage/TriageItemRow.test.tsx | 22 | 22 | - |
| client/src/components/triage/TriagePills.test.tsx | 3 | 3 | - |
| client/src/components/triage/TriageProjectStatus.test.tsx | 5 | 5 | - |
| client/src/components/triage/TriageQuickEdit.test.tsx | 10 | 10 | - |
| client/src/components/triage/fixNowIntent.test.ts | 10 | 6 | module_anchored |
| client/src/components/wizard/AssistantWizard/AssistantWizard.test.tsx | 8 | 8 | - |
| client/src/components/wizard/AssistantWizard/AssistantWizardPage.test.tsx | 5 | 5 | - |
| client/src/components/wizard/AssistantWizard/assistantWizardState.test.ts | 9 | 9 | - |
| client/src/components/wizard/IntentWizard/AdoptResult.live.test.tsx | 10 | 10 | - |
| client/src/components/wizard/IntentWizard/FirstContact.test.tsx | 5 | 5 | - |
| client/src/components/wizard/IntentWizard/FlightPlanRail.test.tsx | 4 | 0 | module_anchored |
| client/src/components/wizard/IntentWizard/GradeRing.motion.test.tsx | 2 | 2 | - |
| client/src/components/wizard/IntentWizard/IntentWizard.grade.test.tsx | 10 | 0 | module_anchored |
| client/src/components/wizard/IntentWizard/IntentWizard.test.tsx | 7 | 7 | - |
| client/src/components/wizard/IntentWizard/IntentWizardPage.test.tsx | 5 | 5 | - |
| client/src/components/wizard/IntentWizard/ReadinessGate.calm.test.tsx | 3 | 3 | - |
| client/src/components/wizard/IntentWizard/ReadinessGate.legibility.test.ts | 2 | 2 | - |
| client/src/components/wizard/IntentWizard/adoptLiveRows.test.ts | 5 | 5 | - |
| client/src/components/wizard/IntentWizard/adoptSnapshotProfile.test.ts | 3 | 3 | - |
| client/src/components/wizard/IntentWizard/briefIntakeContract.test.ts | 10 | 10 | - |
| client/src/components/wizard/IntentWizard/buttons.test.tsx | 4 | 0 | uncertain |
| client/src/components/wizard/IntentWizard/contract.test.ts | 13 | 13 | - |
| client/src/components/wizard/IntentWizard/customProfile.test.tsx | 11 | 11 | - |
| client/src/components/wizard/IntentWizard/launchFlow.test.tsx | 3 | 3 | - |
| client/src/components/wizard/IntentWizard/noFcDemo.test.ts | 1 | 0 | uncertain |
| client/src/components/wizard/IntentWizard/noSynthesizedScore.test.ts | 4 | 0 | module_anchored |
| client/src/components/wizard/IntentWizard/reportShape.test.ts | 15 | 0 | module_anchored |
| client/src/components/wizard/IntentWizard/standalone-doors.test.tsx | 6 | 6 | - |
| client/src/components/wizard/IntentWizard/useGradeReport.test.ts | 6 | 6 | - |
| client/src/components/wizard/IntentWizard/useWizardLaunch.test.ts | 7 | 7 | - |
| client/src/components/wizard/IntentWizard/wiring.test.tsx | 9 | 9 | - |
| client/src/components/wizard/ProjectSettingsDialog.test.tsx | 6 | 6 | - |
| client/src/components/wizard/ProjectWizard.shared.test.tsx | 3 | 3 | - |
| client/src/components/wizard/ProjectWizard.test.tsx | 9 | 0 | module_anchored |
| client/src/components/wizard/StackProfileStep.test.tsx | 4 | 0 | module_anchored |
| client/src/external/incremental-session-parse.mechanism.test.ts | 2 | 0 | module_anchored |
| client/src/external/incremental-session-parse.test.ts | 11 | 0 | module_anchored |
| client/src/external/parsers/stop-hook.test.ts | 8 | 0 | module_anchored |
| client/src/external/parsers/transcript-fingerprints.roundtrip.test.ts | 5 | 0 | module_anchored |
| client/src/external/session-parser.coordinator-attachment.test.ts | 3 | 3 | - |
| client/src/external/session-parser.handback-attachment.test.ts | 4 | 4 | - |
| client/src/external/session-parser.handback-cross-session.test.ts | 9 | 9 | - |
| client/src/external/session-parser.handback.test.ts | 18 | 18 | - |
| client/src/external/session-parser.slash-args.test.ts | 6 | 6 | - |
| client/src/external/session-parser.test.ts | 76 | 0 | module_anchored |
| client/src/hooks/useAutoScroll.test.ts | 12 | 0 | module_anchored |
| client/src/hooks/useBoardFilters.axes.test.ts | 4 | 4 | - |
| client/src/hooks/useBoardFilters.test.ts | 15 | 15 | - |
| client/src/hooks/useCampaignRuntime.test.tsx | 4 | 4 | - |
| client/src/hooks/useCampaigns.test.tsx | 3 | 0 | module_anchored |
| client/src/hooks/useCodextenderModels.test.tsx | 3 | 0 | module_anchored |
| client/src/hooks/useContinuePipeline.test.ts | 7 | 0 | module_anchored |
| client/src/hooks/useCountUp.test.tsx | 5 | 5 | - |
| client/src/hooks/useDensity.test.ts | 4 | 4 | - |
| client/src/hooks/useDesignScreens.test.tsx | 4 | 4 | - |
| client/src/hooks/useDialogHandoff.test.ts | 4 | 4 | - |
| client/src/hooks/useDismissCampaign.test.tsx | 3 | 0 | module_anchored |
| client/src/hooks/useExternalTasks.boardcolumn.test.ts | 8 | 1 | module_anchored |
| client/src/hooks/useFileExistence.test.ts | 4 | 0 | module_anchored |
| client/src/hooks/useHideIgnored.test.ts | 6 | 0 | module_anchored |
| client/src/hooks/useIsCompactViewport.test.ts | 11 | 0 | module_anchored |
| client/src/hooks/useKeyboardMap.test.tsx | 9 | 9 | - |
| client/src/hooks/useKeyboardViewportFit.test.ts | 7 | 1 | module_anchored |
| client/src/hooks/useLaunchCampaign.test.ts | 5 | 1 | module_anchored |
| client/src/hooks/useLaunchCampaignStep.test.ts | 6 | 4 | module_anchored |
| client/src/hooks/useLaunchMasterRun.test.ts | 11 | 0 | module_anchored |
| client/src/hooks/useLeadInventory.test.ts | 1 | 0 | module_anchored |
| client/src/hooks/useListKeyboardNav.test.tsx | 9 | 0 | module_anchored |
| client/src/hooks/useLocalStorage.test.ts | 5 | 0 | module_anchored |
| client/src/hooks/useMissionFileOpen.test.tsx | 2 | 2 | - |
| client/src/hooks/useMissionLive.hidden.test.tsx | 1 | 1 | - |
| client/src/hooks/useMissionLive.hook.test.tsx | 2 | 2 | - |
| client/src/hooks/useMissionLive.test.ts | 11 | 11 | - |
| client/src/hooks/useMissionSidebar.test.ts | 3 | 3 | - |
| client/src/hooks/useMissionState.test.tsx | 7 | 0 | module_anchored |
| client/src/hooks/useOrgChartPresence.test.ts | 7 | 5 | module_anchored |
| client/src/hooks/useOrgRoster.test.ts | 1 | 0 | module_anchored |
| client/src/hooks/useOrgThreads.test.ts | 1 | 0 | module_anchored |
| client/src/hooks/useParsedTranscript.test.ts | 3 | 0 | module_anchored |
| client/src/hooks/usePhaseMapping.test.ts | 1 | 0 | module_anchored |
| client/src/hooks/useProjectActions.standalone.test.tsx | 3 | 3 | - |
| client/src/hooks/useProjectFilter.test.ts | 7 | 0 | module_anchored |
| client/src/hooks/useProjects.test.ts | 1 | 0 | module_anchored |
| client/src/hooks/useReducedMotion.test.ts | 6 | 6 | - |
| client/src/hooks/useRunConfig.test.ts | 6 | 0 | module_anchored |
| client/src/hooks/useRunData.test.tsx | 6 | 0 | module_anchored |
| client/src/hooks/useSSE.test.ts | 23 | 0 | module_anchored |
| client/src/hooks/useStartCampaign.test.tsx | 2 | 0 | module_anchored |
| client/src/hooks/useTaskTranscript.accumulate.test.ts | 10 | 0 | module_anchored |
| client/src/hooks/useTaskTranscript.cursor-reset.test.ts | 5 | 0 | module_anchored |
| client/src/hooks/useTaskTranscript.cursor.test.ts | 3 | 0 | module_anchored |
| client/src/hooks/useTaskTranscript.resilience.test.ts | 3 | 0 | module_anchored |
| client/src/hooks/useTaskTranscript.test.ts | 9 | 0 | module_anchored |
| client/src/hooks/useTerminalExpanded.test.tsx | 2 | 2 | - |
| client/src/hooks/useTerminalSocket.heartbeat.test.ts | 3 | 0 | module_anchored |
| client/src/hooks/useTerminalSocket.osresume.test.ts | 10 | 0 | module_anchored |
| client/src/hooks/useTerminalSocket.refocus.test.ts | 8 | 0 | module_anchored |
| client/src/hooks/useTerminalSocket.test.ts | 17 | 17 | - |
| client/src/hooks/useThreePaneLayout.test.ts | 16 | 16 | - |
| client/src/hooks/useTriage.test.ts | 2 | 2 | - |
| client/src/hooks/useTriageDeepLink.test.tsx | 5 | 5 | - |
| client/src/hooks/useTriageViewState.test.ts | 7 | 7 | - |
| client/src/hooks/useViewerTabs.test.ts | 6 | 0 | candidate |
| client/src/hooks/wsHeartbeat.test.ts | 7 | 0 | module_anchored |
| client/src/hooks/wsLiveness.interaction.test.ts | 7 | 0 | module_anchored |
| client/src/hooks/wsLiveness.wake.test.ts | 3 | 0 | module_anchored |
| client/src/hooks/wsReconnectSchedule.test.ts | 14 | 0 | module_anchored |
| client/src/hooks/wsWakeDetector.test.ts | 5 | 0 | module_anchored |
| client/src/layouts/MainLayout.reminders.test.tsx | 4 | 4 | - |
| client/src/layouts/MainLayout.test.tsx | 6 | 6 | - |
| client/src/lib/agentTranscriptFeed.nested.test.ts | 3 | 3 | - |
| client/src/lib/agentTranscriptFeed.test.ts | 16 | 16 | - |
| client/src/lib/agentsTree.test.ts | 6 | 6 | - |
| client/src/lib/api.test.ts | 4 | 0 | module_anchored |
| client/src/lib/askUserPayload.test.ts | 15 | 0 | module_anchored |
| client/src/lib/assistantApi.test.ts | 3 | 3 | - |
| client/src/lib/assistantOwner.test.ts | 10 | 10 | - |
| client/src/lib/assistantWizardApi.test.ts | 3 | 3 | - |
| client/src/lib/auditKindLabels.test.ts | 3 | 1 | module_anchored |
| client/src/lib/auditTimelineMerge.test.ts | 17 | 0 | uncertain |
| client/src/lib/auqStallInstrumentation.test.ts | 4 | 0 | candidate |
| client/src/lib/boardColumnApi.test.ts | 7 | 0 | module_anchored |
| client/src/lib/boardFilterModel.test.ts | 7 | 7 | - |
| client/src/lib/boardLanePrefs.test.ts | 3 | 3 | - |
| client/src/lib/campaignSlug.test.ts | 7 | 7 | - |
| client/src/lib/campaignsApi.selectors.test.ts | 25 | 3 | module_anchored |
| client/src/lib/campaignsApi.test.ts | 16 | 6 | module_anchored |
| client/src/lib/classifyPhase.test.ts | 8 | 0 | module_anchored |
| client/src/lib/clipboard.test.ts | 6 | 0 | module_anchored |
| client/src/lib/collapseAskUserQuestion.test.ts | 9 | 0 | candidate |
| client/src/lib/columnMoveUndo.test.ts | 7 | 7 | - |
| client/src/lib/commandRegistry.test.ts | 11 | 11 | - |
| client/src/lib/designManifest.test.ts | 9 | 9 | - |
| client/src/lib/designReviewApi.test.ts | 3 | 3 | - |
| client/src/lib/domainsApi.test.ts | 1 | 0 | module_anchored |
| client/src/lib/externalApi.inboxItem.type.test.ts | 4 | 0 | uncertain |
| client/src/lib/extractFileMentions.test.ts | 18 | 0 | module_anchored |
| client/src/lib/extractFileMentions.viewable.test.ts | 1 | 0 | module_anchored |
| client/src/lib/fileExistsApi.test.ts | 4 | 0 | module_anchored |
| client/src/lib/foldToolResults.test.ts | 7 | 0 | candidate |
| client/src/lib/formatChord.test.ts | 8 | 8 | - |
| client/src/lib/formatModelLabel.test.ts | 10 | 0 | candidate |
| client/src/lib/glossary.test.ts | 8 | 8 | - |
| client/src/lib/inboxViewStorage.test.ts | 4 | 4 | - |
| client/src/lib/intentGuards.test.ts | 5 | 0 | candidate |
| client/src/lib/intentLabels.test.ts | 4 | 4 | - |
| client/src/lib/launchFailure.test.ts | 18 | 17 | uncertain |
| client/src/lib/lazyPage.test.tsx | 14 | 14 | - |
| client/src/lib/leadQuestionApi.test.ts | 2 | 0 | module_anchored |
| client/src/lib/leadTags.test.ts | 15 | 1 | module_anchored |
| client/src/lib/localStorage.test.ts | 8 | 0 | module_anchored |
| client/src/lib/markdownEditorElements.test.ts | 23 | 23 | - |
| client/src/lib/markdownFileApi.test.ts | 5 | 5 | - |
| client/src/lib/markdownRawHtmlBlock.detect.test.ts | 10 | 10 | - |
| client/src/lib/markdownRawHtmlBlock.test.ts | 14 | 14 | - |
| client/src/lib/markdownSaveText.hidden.test.ts | 16 | 16 | - |
| client/src/lib/markdownSaveText.test.ts | 18 | 18 | - |
| client/src/lib/markdownTablePreserve.test.ts | 9 | 9 | - |
| client/src/lib/markdownTiptap.envelope.test.ts | 13 | 0 | module_anchored |
| client/src/lib/markdownTiptap.test.ts | 15 | 15 | - |
| client/src/lib/masterRunApi.test.ts | 4 | 0 | module_anchored |
| client/src/lib/mergeCommitted.test.ts | 13 | 0 | candidate |
| client/src/lib/missionActivityFeed.explanation.test.ts | 10 | 2 | module_anchored |
| client/src/lib/missionActivityFeed.splitTurn.test.ts | 11 | 0 | module_anchored |
| client/src/lib/missionActivityFeed.test.ts | 22 | 3 | module_anchored |
| client/src/lib/missionActivityFeed.timestampAndBanner.test.ts | 11 | 0 | module_anchored |
| client/src/lib/missionActivityFeed.uxGaps.test.ts | 18 | 0 | module_anchored |
| client/src/lib/missionActivityFeed.wordlessCards.test.ts | 10 | 0 | module_anchored |
| client/src/lib/missionActivityFeedAuthoringRollback.test.ts | 13 | 0 | module_anchored |
| client/src/lib/missionActivityFeedAuthoringTrack.test.ts | 40 | 0 | module_anchored |
| client/src/lib/missionActivityFeedAuthoringWindow.test.ts | 3 | 0 | module_anchored |
| client/src/lib/missionActivityFeedBlockerAndTdd.test.ts | 11 | 1 | module_anchored |
| client/src/lib/missionActivityFeedClassify.test.ts | 25 | 0 | module_anchored |
| client/src/lib/missionActivityFeedCommandCount.test.ts | 2 | 0 | module_anchored |
| client/src/lib/missionActivityFeedCompaction.test.ts | 6 | 6 | - |
| client/src/lib/missionActivityFeedFields.test.ts | 27 | 4 | module_anchored |
| client/src/lib/missionActivityFeedGateSynthesis.test.ts | 7 | 0 | module_anchored |
| client/src/lib/missionActivityFeedRestoreAging.test.ts | 2 | 0 | module_anchored |
| client/src/lib/missionActivityFeedResult.test.ts | 8 | 8 | - |
| client/src/lib/missionActivityFeedSamePath.test.ts | 10 | 0 | module_anchored |
| client/src/lib/missionActivityFeedSessionStart.test.ts | 3 | 0 | module_anchored |
| client/src/lib/missionActivityFeedSubrunner.test.ts | 29 | 3 | module_anchored |
| client/src/lib/missionActivityFeedSubrunnerAttachment.test.ts | 7 | 2 | module_anchored |
| client/src/lib/missionActivityFeedText.test.ts | 6 | 0 | module_anchored |
| client/src/lib/missionActivityFeedTextExcerpt.test.ts | 2 | 2 | - |
| client/src/lib/missionActivityFeedTrackWritten.test.ts | 8 | 0 | module_anchored |
| client/src/lib/missionActivityFeedTransientClassifierError.test.ts | 14 | 3 | module_anchored |
| client/src/lib/missionActivityFeedTurn.test.ts | 12 | 0 | module_anchored |
| client/src/lib/missionArtifacts.test.ts | 29 | 29 | - |
| client/src/lib/missionArtifacts.tests-chip.test.ts | 18 | 18 | - |
| client/src/lib/missionAskItems.test.ts | 16 | 16 | - |
| client/src/lib/motion.stagger.test.tsx | 3 | 3 | - |
| client/src/lib/motion.test.ts | 11 | 11 | - |
| client/src/lib/narrator-facts.test.ts | 22 | 22 | - |
| client/src/lib/narrator-prose.test.ts | 15 | 15 | - |
| client/src/lib/narrator-rails.test.ts | 11 | 11 | - |
| client/src/lib/narrator-transcript.test.ts | 26 | 4 | module_anchored |
| client/src/lib/narrator-transcript.windowing.test.ts | 5 | 5 | - |
| client/src/lib/narrator.test.ts | 11 | 11 | - |
| client/src/lib/navDestinations.test.ts | 3 | 3 | - |
| client/src/lib/orgApi.test.ts | 11 | 0 | module_anchored |
| client/src/lib/orgBlockDigest.test.ts | 3 | 3 | - |
| client/src/lib/orgDecisionKey.test.ts | 1 | 1 | - |
| client/src/lib/orgDecisionsApi.daemon-header.test.ts | 12 | 12 | - |
| client/src/lib/orgDecisionsApi.hardening.test.ts | 3 | 3 | - |
| client/src/lib/orgDecisionsApi.note-reason.test.ts | 3 | 3 | - |
| client/src/lib/orgDecisionsApi.skipped.test.ts | 6 | 6 | - |
| client/src/lib/orgDecisionsApi.test.ts | 18 | 6 | module_anchored |
| client/src/lib/orgLearningLabel.test.ts | 6 | 6 | - |
| client/src/lib/orgProposedView.evidence-forms.test.ts | 5 | 5 | - |
| client/src/lib/orgProposedView.evidence-quote.test.ts | 3 | 3 | - |
| client/src/lib/orgProposedView.record-evidence.test.ts | 4 | 4 | - |
| client/src/lib/orgProposedView.test.ts | 10 | 10 | - |
| client/src/lib/pathProbe.test.ts | 3 | 3 | - |
| client/src/lib/phaseMapping.test.ts | 11 | 0 | candidate |
| client/src/lib/phaseStyle.test.ts | 22 | 0 | module_anchored |
| client/src/lib/pipelineProgress.test.ts | 8 | 8 | - |
| client/src/lib/projectColor.test.ts | 7 | 0 | module_anchored |
| client/src/lib/projectLogStats.test.ts | 8 | 8 | - |
| client/src/lib/proofLines.test.ts | 28 | 27 | module_anchored |
| client/src/lib/rawTextFidelity.test.ts | 6 | 6 | - |
| client/src/lib/recordNodes.test.ts | 7 | 7 | - |
| client/src/lib/resolveNetworkProfile.test.ts | 11 | 0 | candidate |
| client/src/lib/resolveProxyTarget.precedence.test.ts | 8 | 0 | candidate |
| client/src/lib/resolveProxyTarget.test.ts | 9 | 0 | candidate |
| client/src/lib/resolveTailscaleIp.test.ts | 12 | 0 | candidate |
| client/src/lib/resolveViteHost.test.ts | 13 | 0 | candidate |
| client/src/lib/run-config-v2.test.ts | 4 | 0 | module_anchored |
| client/src/lib/runDataApi.test.ts | 4 | 4 | - |
| client/src/lib/sessionFileApi.refused.test.ts | 3 | 3 | - |
| client/src/lib/sessionInfoFormat.test.ts | 7 | 7 | - |
| client/src/lib/sortDeferred.test.ts | 6 | 0 | module_anchored |
| client/src/lib/stage-derivation.scenarios.test.ts | 15 | 15 | - |
| client/src/lib/stage-derivation.test.ts | 13 | 9 | module_anchored |
| client/src/lib/stage-markers.test.ts | 15 | 15 | - |
| client/src/lib/standaloneView.test.tsx | 7 | 7 | - |
| client/src/lib/tableAutoFit.test.ts | 6 | 0 | module_anchored |
| client/src/lib/taskDeepLink.test.ts | 10 | 10 | - |
| client/src/lib/taskLifecycle.test.ts | 7 | 0 | module_anchored |
| client/src/lib/taskSort.test.ts | 12 | 12 | - |
| client/src/lib/terminalAppearance.test.ts | 11 | 11 | - |
| client/src/lib/triageBoardModel.test.ts | 16 | 16 | - |
| client/src/lib/triageFilterSort.test.ts | 22 | 22 | - |
| client/src/lib/triageFindings.test.ts | 4 | 4 | - |
| client/src/lib/triageGrouping.test.ts | 6 | 6 | - |
| client/src/lib/triageHelpDoc.test.ts | 3 | 3 | - |
| client/src/lib/triageHelpText.test.ts | 8 | 8 | - |
| client/src/lib/triageProjectOrder.test.ts | 7 | 7 | - |
| client/src/lib/triageSnooze.test.ts | 5 | 5 | - |
| client/src/lib/triageTaskLinks.test.ts | 5 | 5 | - |
| client/src/lib/triageViewStorage.test.ts | 8 | 8 | - |
| client/src/lib/useDraft.test.tsx | 1 | 1 | - |
| client/src/lib/viewerTarget.test.ts | 10 | 10 | - |
| client/src/lib/virtualizerSizeCache.test.ts | 17 | 0 | candidate |
| client/src/lib/wakeTasks.test.ts | 4 | 4 | - |
| client/src/lib/widthClass.test.ts | 2 | 2 | - |
| client/src/pages/AssistantPage.edit.skillfix.test.tsx | 7 | 7 | - |
| client/src/pages/AssistantPage.edit.test.tsx | 6 | 6 | - |
| client/src/pages/AssistantPage.test.tsx | 11 | 11 | - |
| client/src/pages/InboxPage.emptyState.test.tsx | 3 | 3 | - |
| client/src/pages/InboxPage.filter.test.tsx | 3 | 3 | - |
| client/src/pages/InboxPage.newReminder.test.tsx | 3 | 3 | - |
| client/src/pages/InboxPage.reminders.details.test.tsx | 10 | 10 | - |
| client/src/pages/InboxPage.reminders.test.tsx | 8 | 8 | - |
| client/src/pages/InboxPage.test.tsx | 20 | 20 | - |
| client/src/pages/InboxPage.view.test.tsx | 6 | 6 | - |
| client/src/pages/LeadInventoryPage.test.tsx | 3 | 2 | module_anchored |
| client/src/pages/MoreDiagnostics.phone.test.tsx | 4 | 4 | - |
| client/src/pages/OrgPage.test.tsx | 6 | 4 | module_anchored |
| client/src/pages/OrgPage.thread.test.tsx | 3 | 1 | module_anchored |
| client/src/pages/ProjectsPage.loadError.test.tsx | 2 | 0 | module_anchored |
| client/src/pages/ProjectsPage.test.tsx | 16 | 0 | module_anchored |
| client/src/pages/RootRoute.test.tsx | 6 | 6 | - |
| client/src/pages/SettingsPage.phone.test.tsx | 8 | 8 | - |
| client/src/pages/SettingsPage.test.tsx | 3 | 1 | module_anchored |
| client/src/pages/ShipsLogPage.test.tsx | 11 | 10 | module_anchored |
| client/src/pages/TaskBoardPage.test.tsx | 6 | 5 | module_anchored |
| client/src/pages/TaskDetailPage.deepLink.test.tsx | 3 | 3 | - |
| client/src/pages/TaskDetailPage.test.tsx | 7 | 0 | uncertain |
| client/src/pages/TriagePage.test.tsx | 13 | 13 | - |
| client/src/pages/inbox/AssistantItems.test.tsx | 8 | 8 | - |
| client/src/pages/inbox/AssistantItems.watcher.paired.test.tsx | 6 | 6 | - |
| client/src/pages/inbox/AssistantItems.watcher.reads.test.tsx | 5 | 5 | - |
| client/src/pages/inbox/AssistantItems.watcher.test.tsx | 9 | 9 | - |
| client/src/pages/inbox/FoldReminders.test.tsx | 7 | 7 | - |
| client/src/pages/inbox/InboxCard.LeadQuestion.test.tsx | 11 | 11 | - |
| client/src/pages/inbox/InboxCard.codex.test.tsx | 8 | 8 | - |
| client/src/pages/inbox/InboxCard.exhaustive.type.test.ts | 2 | 1 | module_anchored |
| client/src/pages/inbox/InboxCard.phaseGate.test.tsx | 2 | 2 | - |
| client/src/pages/inbox/InboxCard.terminalFallback.test.tsx | 8 | 8 | - |
| client/src/pages/inbox/InboxCard.test.tsx | 12 | 12 | - |
| client/src/pages/inbox/InboxPage.devices.test.tsx | 11 | 11 | - |
| client/src/pages/inbox/InboxPage.revisions.test.tsx | 12 | 12 | - |
| client/src/pages/inbox/InboxProjectSection.test.tsx | 8 | 8 | - |
| client/src/pages/inbox/InboxResumeButton.test.tsx | 5 | 5 | - |
| client/src/pages/inbox/ReminderBanners.test.tsx | 4 | 4 | - |
| client/src/pages/inbox/inbox-no-writepath.test.ts | 6 | 6 | - |
| client/src/pages/inbox/inboxRowModel.assistant-session.test.ts | 4 | 4 | - |
| client/src/pages/inbox/inboxRowModel.test.ts | 12 | 12 | - |
| client/src/pages/inbox/reminderModel.test.ts | 8 | 8 | - |
| client/src/pages/inbox/reminderProblems.test.ts | 12 | 12 | - |
| client/src/pages/inbox/useInboxData.derivation.test.ts | 3 | 0 | module_anchored |
| client/src/pages/inbox/useInboxData.test.ts | 4 | 0 | module_anchored |
| client/src/pages/inbox/useReminderActions.openTriage.test.tsx | 2 | 2 | - |
| client/src/pages/inbox/watcherPlacement.test.ts | 12 | 12 | - |
| client/src/router.test.tsx | 6 | 6 | - |
| client/src/stores/chatStore.test.ts | 6 | 0 | candidate |
| client/src/stores/turnStatusStore.test.ts | 11 | 0 | candidate |
| client/src/styles/command-center.test.ts | 4 | 0 | uncertain |
| client/src/styles/mission-a11y.contrast.test.ts | 2 | 2 | - |
| client/src/styles/mission-a11y.guards.test.ts | 10 | 10 | - |
| client/src/styles/mission-chat-scale.test.ts | 4 | 4 | - |
| client/src/styles/mission-layout-parity.test.ts | 4 | 4 | - |
| client/src/styles/mission-result.test.ts | 7 | 7 | - |
| client/src/styles/mission-sidebar.test.ts | 5 | 5 | - |
| client/src/styles/no-hardcoded-colors.test.ts | 2 | 0 | gate_or_hook |
| client/src/styles/on-photo-legibility.test.ts | 8 | 8 | - |
| client/src/styles/safe-area.test.ts | 2 | 2 | - |
| client/src/styles/tokens.contrast.test.ts | 13 | 11 | uncertain |
| client/src/styles/tokens.no-dead-vars.test.ts | 3 | 3 | - |
| client/src/styles/top-bar.test.ts | 5 | 5 | - |
| client/src/styles/triage-rows.css.test.ts | 3 | 3 | - |
| client/src/styles/type-scale.test.ts | 4 | 4 | - |
| client/src/test/a18-terminal-fences.test.ts | 8 | 3 | gate_or_hook |
| client/src/test/adopt-scan-findings-sync.test.ts | 1 | 1 | - |
| client/src/test/campaigns-no-triage-coupling.test.ts | 3 | 0 | gate_or_hook |
| client/src/test/claude-md-lean.test.ts | 1 | 0 | gate_or_hook |
| client/src/test/create-cta-standard.test.ts | 5 | 1 | gate_or_hook |
| client/src/test/doc-sync.test.ts | 3 | 0 | gate_or_hook |
| client/src/test/e2e-leads-rm-guard.test.ts | 4 | 4 | - |
| client/src/test/fonts-selfhosted.test.ts | 4 | 0 | gate_or_hook |
| client/src/test/lazy-route-stylesheets.test.ts | 2 | 2 | - |
| client/src/test/markdown-table-vertical-align.test.ts | 2 | 0 | gate_or_hook |
| client/src/test/mermaid-security-level.test.ts | 2 | 0 | gate_or_hook |
| client/src/test/mission-agents-css-scope.test.ts | 1 | 1 | - |
| client/src/test/mission-typography-invariant.test.ts | 11 | 11 | - |
| client/src/test/modal-scroll-body-invariant.test.ts | 3 | 0 | gate_or_hook |
| client/src/test/profile-name-rule-sync.test.ts | 2 | 2 | - |
| client/src/test/shell-scroll-invariant.test.ts | 3 | 0 | gate_or_hook |
| scripts/deploy-swap.test.mjs | 14 | 0 | gate_or_hook |
| scripts/deploy-tsx-scope-filter.test.js | 12 | 0 | gate_or_hook |
| scripts/deploy-tsx-scope.test.js | 9 | 0 | gate_or_hook |
| scripts/install-windows.test.mjs | 5 | 0 | gate_or_hook |
| scripts/kill-targets.test.js | 22 | 0 | gate_or_hook |
| scripts/repair-claude-json.test.mjs | 24 | 0 | gate_or_hook |
| scripts/start-server-production.sh.test.mjs | 13 | 0 | gate_or_hook |
| scripts/start-server-production.test.mjs | 15 | 0 | gate_or_hook |
| scripts/stop-server.test.mjs | 6 | 0 | gate_or_hook |
| scripts/tailscale-https.test.mjs | 6 | 0 | gate_or_hook |
| server/src/config.test.ts | 16 | 0 | module_anchored |
| server/src/contracts/answer.contract.test.ts | 8 | 8 | - |
| server/src/contracts/start-in-terminal.contract.answers.test.ts | 10 | 10 | - |
| server/src/contracts/start-in-terminal.contract.test.ts | 3 | 3 | - |
| server/src/contracts/wake-task.contract.test.ts | 3 | 3 | - |
| server/src/core/actions-schema-validator.boolean-default.test.ts | 2 | 2 | - |
| server/src/core/actions-schema-validator.test.ts | 25 | 0 | uncertain |
| server/src/core/actions-substitute.session-name.test.ts | 10 | 0 | uncertain |
| server/src/core/actions-substitute.slash-command.test.ts | 10 | 0 | module_anchored |
| server/src/core/actions-substitute.slug.test.ts | 13 | 13 | - |
| server/src/core/actions-substitute.test.ts | 78 | 78 | - |
| server/src/core/adopt-scan-findings.test.ts | 10 | 10 | - |
| server/src/core/adopt-scan.test.ts | 15 | 15 | - |
| server/src/core/campaign-events.test.ts | 14 | 5 | module_anchored |
| server/src/core/campaign-loop-state.test.ts | 17 | 0 | module_anchored |
| server/src/core/campaign-loop-state.worktree.test.ts | 16 | 0 | module_anchored |
| server/src/core/campaign-parse.test.ts | 20 | 0 | module_anchored |
| server/src/core/campaign-paths.test.ts | 9 | 9 | - |
| server/src/core/campaign-provenance.test.ts | 17 | 17 | - |
| server/src/core/campaign-readiness-schema.test.ts | 9 | 0 | uncertain |
| server/src/core/campaign-readiness.test.ts | 23 | 0 | module_anchored |
| server/src/core/campaign-status-json.test.ts | 8 | 0 | module_anchored |
| server/src/core/campaign-store.depends-on.test.ts | 5 | 0 | module_anchored |
| server/src/core/campaign-store.test.ts | 21 | 0 | module_anchored |
| server/src/core/campaign-write.test.ts | 9 | 0 | uncertain |
| server/src/core/cascade-delete-project-tasks.test.ts | 5 | 5 | - |
| server/src/core/claim-record-lock-symlink.test.ts | 2 | 0 | module_anchored |
| server/src/core/claim-record-lock.test.ts | 5 | 0 | uncertain |
| server/src/core/claude-bin-resolver.fallback.test.ts | 8 | 0 | uncertain |
| server/src/core/claude-bin-resolver.path-self-heal.test.ts | 8 | 0 | module_anchored |
| server/src/core/claude-theme-reader.test.ts | 9 | 9 | - |
| server/src/core/cli-child-spawn.test.ts | 12 | 0 | uncertain |
| server/src/core/cli-compat.probe-spawn.test.ts | 8 | 0 | uncertain |
| server/src/core/cli-compat.test.ts | 10 | 0 | module_anchored |
| server/src/core/codex-models-probe.test.ts | 10 | 10 | - |
| server/src/core/codex-oracle-runner.test.ts | 6 | 0 | module_anchored |
| server/src/core/codex-status-report.test.ts | 8 | 0 | module_anchored |
| server/src/core/codex-task-watcher.delivery.test.ts | 5 | 0 | module_anchored |
| server/src/core/codex-task-watcher.echo.test.ts | 8 | 8 | - |
| server/src/core/codex-task-watcher.test.ts | 15 | 2 | module_anchored |
| server/src/core/codex-task-watcher.thread-discovery.test.ts | 7 | 0 | module_anchored |
| server/src/core/codex-terminal-signal-detect.test.ts | 11 | 0 | module_anchored |
| server/src/core/codex-thread-discovery.test.ts | 8 | 0 | module_anchored |
| server/src/core/codextender-auth-file-sweep.test.ts | 6 | 0 | module_anchored |
| server/src/core/codextender-proxy-probe.max-context-tokens.test.ts | 9 | 0 | module_anchored |
| server/src/core/codextender-proxy-probe.test.ts | 18 | 0 | module_anchored |
| server/src/core/compliance-dimensions.test.ts | 9 | 9 | - |
| server/src/core/compliance-reader.test.ts | 14 | 3 | uncertain |
| server/src/core/contract-version.test.ts | 12 | 0 | module_anchored |
| server/src/core/custom-profile-loader.test.ts | 18 | 18 | - |
| server/src/core/design-feedback.test.ts | 21 | 21 | - |
| server/src/core/dismissed-campaigns-store.test.ts | 9 | 0 | uncertain |
| server/src/core/doc-bullets.test.ts | 10 | 10 | - |
| server/src/core/event-log-assemble.test.ts | 14 | 14 | - |
| server/src/core/event-log-files.race.test.ts | 2 | 2 | - |
| server/src/core/event-log-files.test.ts | 15 | 15 | - |
| server/src/core/event-log-reader.test.ts | 22 | 22 | - |
| server/src/core/event-log-recovery.test.ts | 10 | 0 | module_anchored |
| server/src/core/event-log-replay.test.ts | 4 | 4 | - |
| server/src/core/gitignore-cache.test.ts | 7 | 0 | module_anchored |
| server/src/core/grade-runner.test.ts | 14 | 14 | - |
| server/src/core/grade-target.test.ts | 14 | 13 | module_anchored |
| server/src/core/inbox-derive.test.ts | 23 | 23 | - |
| server/src/core/intent-report-reader.test.ts | 12 | 12 | - |
| server/src/core/json-schema-subset.test.ts | 12 | 12 | - |
| server/src/core/jsonl-records.faults.test.ts | 5 | 0 | module_anchored |
| server/src/core/jsonl-records.test.ts | 30 | 0 | module_anchored |
| server/src/core/launcher-codex.test.ts | 33 | 1 | module_anchored |
| server/src/core/launcher-codextender.auth-token.test.ts | 3 | 0 | module_anchored |
| server/src/core/launcher-codextender.auto-mode-server.test.ts | 3 | 0 | uncertain |
| server/src/core/launcher-codextender.max-context-tokens.test.ts | 2 | 0 | uncertain |
| server/src/core/launcher-codextender.smoke.test.ts | 6 | 0 | module_anchored |
| server/src/core/launcher-codextender.test.ts | 11 | 0 | uncertain |
| server/src/core/launcher-codextender.tier-aliases.test.ts | 3 | 0 | uncertain |
| server/src/core/launcher.smoke.test.ts | 3 | 0 | uncertain |
| server/src/core/launcher.test.ts | 42 | 0 | module_anchored |
| server/src/core/leadwright-cli-client.contract.test.ts | 7 | 6 | uncertain |
| server/src/core/leadwright-cli-client.hardening.test.ts | 17 | 17 | - |
| server/src/core/leadwright-cli-client.test.ts | 14 | 14 | - |
| server/src/core/leadwright-cli-env.test.ts | 8 | 8 | - |
| server/src/core/leadwright-operator-secret.test.ts | 10 | 10 | - |
| server/src/core/leadwright-process.exited.test.ts | 6 | 6 | - |
| server/src/core/leadwright-state-reader.failclosed.test.ts | 14 | 14 | - |
| server/src/core/leadwright-state-reader.test.ts | 16 | 16 | - |
| server/src/core/leadwright-state-watched-by.test.ts | 3 | 3 | - |
| server/src/core/mission-context/artifacts-requirement-lifecycle.test.ts | 6 | 6 | - |
| server/src/core/mission-context/artifacts-slice2.review-decisions.test.ts | 13 | 13 | - |
| server/src/core/mission-context/artifacts-tests-ac.test.ts | 4 | 4 | - |
| server/src/core/mission-context/artifacts-tests.counts-led.test.ts | 12 | 12 | - |
| server/src/core/mission-context/artifacts-tests.test.ts | 13 | 13 | - |
| server/src/core/mission-context/association.test.ts | 10 | 10 | - |
| server/src/core/mission-context/campaign-artifacts.test.ts | 20 | 20 | - |
| server/src/core/mission-context/decision-drops.probe.test.ts | 12 | 12 | - |
| server/src/core/mission-context/decision-drops.test.ts | 9 | 9 | - |
| server/src/core/mission-context/decisions-composed.test.ts | 11 | 11 | - |
| server/src/core/mission-context/decisions-rev.test.ts | 8 | 8 | - |
| server/src/core/mission-context/decisions.test.ts | 16 | 16 | - |
| server/src/core/mission-context/doc-updates.test.ts | 10 | 10 | - |
| server/src/core/mission-context/fold-map.test.ts | 20 | 20 | - |
| server/src/core/mission-context/iterate-record.test.ts | 5 | 5 | - |
| server/src/core/mission-context/merge-check.origin.test.ts | 8 | 8 | - |
| server/src/core/mission-context/merge-check.race.test.ts | 1 | 1 | - |
| server/src/core/mission-context/merge-check.squash.test.ts | 8 | 8 | - |
| server/src/core/mission-context/merge-check.test.ts | 10 | 10 | - |
| server/src/core/mission-context/merged-events.test.ts | 8 | 8 | - |
| server/src/core/mission-context/pipeline-artifacts.test.ts | 20 | 20 | - |
| server/src/core/mission-context/planned-impact.test.ts | 12 | 12 | - |
| server/src/core/mission-context/pointer.test.ts | 13 | 13 | - |
| server/src/core/mission-context/recovery-schedule.resolver.test.ts | 6 | 6 | - |
| server/src/core/mission-context/recovery-schedule.test.ts | 5 | 5 | - |
| server/src/core/mission-context/ref-event-log.test.ts | 5 | 5 | - |
| server/src/core/mission-context/resolver-parts.supersession-fingerprint.test.ts | 4 | 4 | - |
| server/src/core/mission-context/resolver.candidate-pairing.test.ts | 3 | 3 | - |
| server/src/core/mission-context/resolver.eviction.test.ts | 4 | 4 | - |
| server/src/core/mission-context/resolver.live-run.test.ts | 7 | 7 | - |
| server/src/core/mission-context/resolver.tests-gate.test.ts | 3 | 3 | - |
| server/src/core/mission-context/review-record.test.ts | 11 | 0 | uncertain |
| server/src/core/mission-context/review-record.tolerance.test.ts | 15 | 0 | uncertain |
| server/src/core/mission-context/review-record.validation.test.ts | 11 | 0 | uncertain |
| server/src/core/mission-context/review-state.precedence.test.ts | 10 | 10 | - |
| server/src/core/mission-context/review-state.test.ts | 12 | 12 | - |
| server/src/core/mission-context/run-id-recovery-user-lines.test.ts | 13 | 13 | - |
| server/src/core/mission-context/run-id-recovery.corroboration.test.ts | 14 | 14 | - |
| server/src/core/mission-context/run-id-recovery.merged-ref.test.ts | 5 | 5 | - |
| server/src/core/mission-context/run-id-recovery.test.ts | 18 | 18 | - |
| server/src/core/mission-context/scenario.custom-actions.test.ts | 29 | 29 | - |
| server/src/core/mission-context/scenario.supersession.test.ts | 6 | 6 | - |
| server/src/core/mission-context/scenario.test.ts | 27 | 27 | - |
| server/src/core/mission-context/slice3-context.test.ts | 5 | 5 | - |
| server/src/core/mission-context/slice3-sources.test.ts | 13 | 13 | - |
| server/src/core/mission-context/spec-candidates.test.ts | 16 | 16 | - |
| server/src/core/mission-context/test-evidence.test.ts | 3 | 0 | module_anchored |
| server/src/core/mission-context/tests-diff.test.ts | 18 | 18 | - |
| server/src/core/mission-context/traceability.ac-ids.test.ts | 5 | 5 | - |
| server/src/core/mission-context/traceability.schema-version.test.ts | 4 | 4 | - |
| server/src/core/mission-context/traceability.test.ts | 13 | 13 | - |
| server/src/core/mission-context/traceability.v4-fixture.test.ts | 3 | 3 | - |
| server/src/core/mission-context/worktree-roots.cache.test.ts | 4 | 4 | - |
| server/src/core/mission-context/worktree-roots.test.ts | 12 | 12 | - |
| server/src/core/model-tier-config-reader.layout.test.ts | 2 | 2 | - |
| server/src/core/model-tier-config-reader.test.ts | 11 | 0 | uncertain |
| server/src/core/normalize-fs-path.test.ts | 9 | 0 | module_anchored |
| server/src/core/parameter-resolver.test.ts | 11 | 0 | module_anchored |
| server/src/core/path-guard.test.ts | 18 | 0 | module_anchored |
| server/src/core/powershell-probe.test.ts | 5 | 0 | uncertain |
| server/src/core/pr-status.test.ts | 16 | 0 | uncertain |
| server/src/core/preview-child-lifecycle.branches.test.ts | 21 | 0 | uncertain |
| server/src/core/preview-child-lifecycle.test.ts | 16 | 0 | uncertain |
| server/src/core/preview-child-lifecycle.url.test.ts | 13 | 3 | module_anchored |
| server/src/core/preview-coherence.test.ts | 11 | 0 | module_anchored |
| server/src/core/preview-session-manager.env.test.ts | 1 | 1 | - |
| server/src/core/preview-session-manager.test.ts | 13 | 13 | - |
| server/src/core/preview-session-manager.validation.test.ts | 7 | 7 | - |
| server/src/core/preview-session-manager.win32.test.ts | 6 | 6 | - |
| server/src/core/preview-win32-resolve.test.ts | 7 | 0 | uncertain |
| server/src/core/profile-loader.test.ts | 20 | 0 | module_anchored |
| server/src/core/project-actions-loader.test.ts | 11 | 11 | - |
| server/src/core/project-delete-unassigned.integration.test.ts | 4 | 0 | uncertain |
| server/src/core/project-manager-corrupt-load.test.ts | 16 | 0 | uncertain |
| server/src/core/project-manager.layout.test.ts | 9 | 9 | - |
| server/src/core/project-manager.test.ts | 34 | 1 | uncertain |
| server/src/core/readiness-probe-codex.test.ts | 4 | 4 | - |
| server/src/core/readiness-probe-path.test.ts | 8 | 8 | - |
| server/src/core/readiness-probe-run.test.ts | 13 | 13 | - |
| server/src/core/readiness-probe.test.ts | 14 | 14 | - |
| server/src/core/reminder-cli-runner.integration.test.ts | 3 | 3 | - |
| server/src/core/reminder-cli-runner.test.ts | 14 | 14 | - |
| server/src/core/reminder-contract.test.ts | 9 | 9 | - |
| server/src/core/reminder-mail/compose.test.ts | 19 | 19 | - |
| server/src/core/reminder-mail/service.status.test.ts | 4 | 4 | - |
| server/src/core/reminder-mail/service.test.ts | 23 | 23 | - |
| server/src/core/reminder-mail/settings-timer.test.ts | 23 | 23 | - |
| server/src/core/reminder-mail/transport.integration.test.ts | 4 | 4 | - |
| server/src/core/reminder-main-root.test.ts | 3 | 3 | - |
| server/src/core/run-config-mode.test.ts | 10 | 0 | uncertain |
| server/src/core/run-config-reader.layout.test.ts | 5 | 5 | - |
| server/src/core/run-config-reader.test.ts | 16 | 0 | uncertain |
| server/src/core/run-config-reader.transient.test.ts | 3 | 0 | uncertain |
| server/src/core/run-data-join.file.test.ts | 7 | 0 | module_anchored |
| server/src/core/run-data-join.skipped-boundary.file.test.ts | 8 | 0 | module_anchored |
| server/src/core/run-data-join.test.ts | 23 | 23 | - |
| server/src/core/run-loop-state-reader.test.ts | 11 | 11 | - |
| server/src/core/schema-migration.test.ts | 13 | 0 | module_anchored |
| server/src/core/sdk-sessions-store-bom-and-failed-write.test.ts | 9 | 9 | - |
| server/src/core/sdk-sessions-store-concurrency.test.ts | 4 | 0 | uncertain |
| server/src/core/sdk-sessions-store-merge-edge.test.ts | 6 | 0 | uncertain |
| server/src/core/sdk-sessions-store-merge.test.ts | 6 | 0 | uncertain |
| server/src/core/sdk-sessions-store-refresh-row.test.ts | 5 | 0 | uncertain |
| server/src/core/sdk-sessions-store.boardcolumn.test.ts | 7 | 0 | module_anchored |
| server/src/core/sdk-sessions-store.findByPromoted.test.ts | 6 | 0 | module_anchored |
| server/src/core/sdk-sessions-store.test.ts | 24 | 0 | uncertain |
| server/src/core/sdk-sessions-validate.missioncontext.test.ts | 4 | 4 | - |
| server/src/core/sdk-sessions-validate.runtime-backfill.test.ts | 2 | 0 | module_anchored |
| server/src/core/session-file/access.unit.test.ts | 20 | 20 | - |
| server/src/core/session-file/session-file.unit.test.ts | 6 | 6 | - |
| server/src/core/session-info/collect-tag.test.ts | 4 | 0 | module_anchored |
| server/src/core/session-info/remote-control.test.ts | 2 | 0 | module_anchored |
| server/src/core/session-info/session-info.review-fixes.test.ts | 18 | 18 | - |
| server/src/core/session-info/session-info.test.ts | 13 | 13 | - |
| server/src/core/session-info/small-file.test.ts | 3 | 0 | module_anchored |
| server/src/core/session-info/subagents.resumed.test.ts | 3 | 3 | - |
| server/src/core/session-jsonl-io.test.ts | 16 | 0 | module_anchored |
| server/src/core/session-jsonl-retry.test.ts | 7 | 0 | module_anchored |
| server/src/core/session-parser.test.ts | 17 | 0 | uncertain |
| server/src/core/session-watcher-debug.test.ts | 8 | 0 | uncertain |
| server/src/core/session-watcher.readchunk-positional.test.ts | 10 | 0 | module_anchored |
| server/src/core/session-watcher.single-walk.test.ts | 8 | 0 | uncertain |
| server/src/core/session-watcher.test.ts | 15 | 0 | module_anchored |
| server/src/core/settings-reader.test.ts | 8 | 0 | module_anchored |
| server/src/core/shell-quote.test.ts | 12 | 0 | module_anchored |
| server/src/core/shipslog-docs-reader.test.ts | 6 | 3 | module_anchored |
| server/src/core/shipwright-config-path.test.ts | 12 | 12 | - |
| server/src/core/shipwright-plugin-version-reader.test.ts | 8 | 0 | module_anchored |
| server/src/core/skill-check-ledger.test.ts | 1 | 1 | - |
| server/src/core/task-states.test.ts | 8 | 8 | - |
| server/src/core/terminal-prompt-detect.test.ts | 7 | 0 | uncertain |
| server/src/core/tests-gate.test.ts | 24 | 0 | module_anchored |
| server/src/core/triage-amend.test.ts | 16 | 0 | module_anchored |
| server/src/core/triage-board-read.test.ts | 4 | 0 | uncertain |
| server/src/core/triage-cli-runner.test.ts | 4 | 0 | module_anchored |
| server/src/core/triage-compose.test.ts | 13 | 13 | - |
| server/src/core/triage-contract.test.ts | 5 | 0 | uncertain |
| server/src/core/triage-defer.test.ts | 20 | 0 | module_anchored |
| server/src/core/triage-enrich.test.ts | 8 | 0 | module_anchored |
| server/src/core/triage-lock.test.ts | 2 | 0 | module_anchored |
| server/src/core/triage-origin-async.test.ts | 4 | 4 | - |
| server/src/core/triage-origin.test.ts | 16 | 16 | - |
| server/src/core/triage-paths.test.ts | 9 | 0 | module_anchored |
| server/src/core/triage-store.fixref.test.ts | 5 | 5 | - |
| server/src/core/triage-store.recovery.test.ts | 13 | 0 | uncertain |
| server/src/core/triage-store.test.ts | 13 | 12 | uncertain |
| server/src/core/triage-store.union.test.ts | 12 | 0 | uncertain |
| server/src/core/triage-validation.test.ts | 9 | 0 | uncertain |
| server/src/core/uv-runner.test.ts | 5 | 1 | module_anchored |
| server/src/core/win32-spawn.import-closure.test.ts | 14 | 0 | uncertain |
| server/src/core/win32-spawn.test.ts | 13 | 0 | module_anchored |
| server/src/external-routes-wiring.test.ts | 9 | 4 | uncertain |
| server/src/external/__tests__/api-contract-sweep.test.ts | 9 | 0 | uncertain |
| server/src/external/actions-routes.test.ts | 40 | 1 | uncertain |
| server/src/external/actions-schema-validation.slash-command.test.ts | 9 | 2 | module_anchored |
| server/src/external/actions-schema-validation.test.ts | 8 | 0 | module_anchored |
| server/src/external/actions-upload.test.ts | 16 | 0 | uncertain |
| server/src/external/actions/__tests__/routes.test.ts | 12 | 0 | module_anchored |
| server/src/external/assistant-answer/answer-items.test.ts | 7 | 7 | - |
| server/src/external/assistant-answer/answer-parts.test.ts | 15 | 15 | - |
| server/src/external/assistant-answer/answer-route.carryover.test.ts | 10 | 10 | - |
| server/src/external/assistant-answer/answer-route.guards.test.ts | 13 | 13 | - |
| server/src/external/assistant-answer/answer-route.items.test.ts | 16 | 16 | - |
| server/src/external/assistant-answer/answer-route.live.test.ts | 1 | 1 | - |
| server/src/external/assistant-answer/answer-route.test.ts | 27 | 27 | - |
| server/src/external/assistant-start/assistant-task-ownership.test.ts | 7 | 7 | - |
| server/src/external/assistant-start/assistant-task.test.ts | 9 | 9 | - |
| server/src/external/assistant-start/claude-launch.test.ts | 10 | 10 | - |
| server/src/external/assistant-start/launch-spec-check.test.ts | 10 | 10 | - |
| server/src/external/assistant-start/liveness.get.test.ts | 13 | 13 | - |
| server/src/external/assistant-start/liveness.test.ts | 9 | 9 | - |
| server/src/external/assistant-start/start-caller.test.ts | 2 | 2 | - |
| server/src/external/assistant-start/start-once.test.ts | 17 | 17 | - |
| server/src/external/assistant-start/start-route.live.test.ts | 3 | 3 | - |
| server/src/external/assistant-start/start-route.test.ts | 15 | 15 | - |
| server/src/external/assistant-start/start-route.wake.live.test.ts | 2 | 2 | - |
| server/src/external/assistant-start/start-route.wake.test.ts | 4 | 4 | - |
| server/src/external/assistant-start/wake-close.test.ts | 9 | 9 | - |
| server/src/external/assistant-start/wiring.test.ts | 11 | 11 | - |
| server/src/external/assistant-work/composed.test.ts | 6 | 6 | - |
| server/src/external/assistant-work/prompt-check.test.ts | 6 | 6 | - |
| server/src/external/assistant-work/route-once.test.ts | 14 | 14 | - |
| server/src/external/assistant-work/route-races.test.ts | 10 | 10 | - |
| server/src/external/assistant-work/route-targets.test.ts | 14 | 14 | - |
| server/src/external/assistant-work/route.test.ts | 8 | 8 | - |
| server/src/external/assistant-work/session-view.test.ts | 10 | 10 | - |
| server/src/external/callers-single-walk.test.ts | 2 | 0 | uncertain |
| server/src/external/compliance-route.test.ts | 6 | 6 | - |
| server/src/external/delete-cascade-pty-teardown.test.ts | 1 | 0 | uncertain |
| server/src/external/design-review/__tests__/feedback-write.test.ts | 11 | 3 | uncertain |
| server/src/external/design-review/__tests__/gate.test.ts | 5 | 0 | module_anchored |
| server/src/external/design-review/__tests__/no-write-path.test.ts | 3 | 3 | - |
| server/src/external/design-review/__tests__/serve.test.ts | 13 | 6 | module_anchored |
| server/src/external/events/routes.test.ts | 9 | 9 | - |
| server/src/external/file-route.test.ts | 16 | 0 | module_anchored |
| server/src/external/file-write-route.test.ts | 11 | 11 | - |
| server/src/external/file/__tests__/exists-routes.test.ts | 8 | 0 | module_anchored |
| server/src/external/file/__tests__/routes.test.ts | 8 | 0 | module_anchored |
| server/src/external/file/__tests__/write-symlink-guard.test.ts | 4 | 0 | uncertain |
| server/src/external/inbox/__tests__/routes.codex.test.ts | 5 | 0 | module_anchored |
| server/src/external/inbox/__tests__/routes.test.ts | 7 | 0 | module_anchored |
| server/src/external/inbox/_codex.test.ts | 10 | 0 | module_anchored |
| server/src/external/inbox/_lead.test.ts | 12 | 0 | module_anchored |
| server/src/external/inbox/_phase-gate.test.ts | 9 | 9 | - |
| server/src/external/intent-report-route.test.ts | 5 | 5 | - |
| server/src/external/launch/__tests__/action-substitution-branch.claim-permission.test.ts | 4 | 0 | module_anchored |
| server/src/external/launch/__tests__/campaign-branch.test.ts | 9 | 9 | - |
| server/src/external/launch/__tests__/campaign-step-branch.failopen.test.ts | 2 | 0 | module_anchored |
| server/src/external/launch/__tests__/campaign-step-branch.readiness.test.ts | 13 | 0 | module_anchored |
| server/src/external/launch/__tests__/campaign-step-branch.test.ts | 12 | 12 | - |
| server/src/external/launch/__tests__/claim-permission-perimeter-centralized.test.ts | 2 | 0 | module_anchored |
| server/src/external/launch/__tests__/master-run-branch.stamp.test.ts | 3 | 0 | module_anchored |
| server/src/external/launch/__tests__/master-run-branch.test.ts | 19 | 0 | module_anchored |
| server/src/external/launch/__tests__/routes.slash-command.test.ts | 3 | 0 | module_anchored |
| server/src/external/launch/__tests__/routes.test.ts | 7 | 0 | module_anchored |
| server/src/external/launch/claim-executor-template-arming.test.ts | 9 | 0 | module_anchored |
| server/src/external/launch/claim-holder-gate.test.ts | 10 | 0 | module_anchored |
| server/src/external/launch/claim-holder-launch.test.ts | 7 | 0 | module_anchored |
| server/src/external/launch/codex-slug-pattern-client-sync.test.ts | 1 | 0 | gate_or_hook |
| server/src/external/launch/legacy-fallback-branch.test.ts | 4 | 0 | module_anchored |
| server/src/external/launch/parse-body.codex-model.test.ts | 12 | 0 | module_anchored |
| server/src/external/launch/resume-on-jsonl.test.ts | 5 | 0 | module_anchored |
| server/src/external/launch/runtime-chokepoint.codextender-max-context-tokens.test.ts | 2 | 0 | module_anchored |
| server/src/external/launch/runtime-chokepoint.codextender.test.ts | 13 | 1 | module_anchored |
| server/src/external/launch/runtime-chokepoint.model-override.test.ts | 6 | 0 | module_anchored |
| server/src/external/launch/runtime-chokepoint.probe.test.ts | 2 | 2 | - |
| server/src/external/launch/runtime-chokepoint.test.ts | 18 | 1 | module_anchored |
| server/src/external/media-route.test.ts | 16 | 0 | module_anchored |
| server/src/external/mission-context/association-write.test.ts | 6 | 6 | - |
| server/src/external/mission-context/facts.runconfig-presence.test.ts | 4 | 4 | - |
| server/src/external/mission-context/routes.documents.test.ts | 8 | 8 | - |
| server/src/external/mission-context/routes.integrity.test.ts | 8 | 8 | - |
| server/src/external/mission-context/routes.merge-freshness.test.ts | 4 | 4 | - |
| server/src/external/mission-context/routes.recovery-schedule.test.ts | 6 | 6 | - |
| server/src/external/mission-context/routes.recovery.midfile.test.ts | 2 | 2 | - |
| server/src/external/mission-context/routes.recovery.test.ts | 8 | 8 | - |
| server/src/external/mission-context/routes.slice3-tab-hide.test.ts | 11 | 11 | - |
| server/src/external/mission-context/routes.slice3.test.ts | 9 | 9 | - |
| server/src/external/mission-context/routes.test.ts | 15 | 15 | - |
| server/src/external/mission-context/routes.tests-git-recovery.test.ts | 2 | 2 | - |
| server/src/external/mission-context/wire.test.ts | 4 | 4 | - |
| server/src/external/model-config/routes.test.ts | 2 | 0 | module_anchored |
| server/src/external/org/__tests__/_helpers.test.ts | 23 | 0 | module_anchored |
| server/src/external/org/__tests__/beat-register-confidence-probes.test.ts | 4 | 1 | uncertain |
| server/src/external/org/__tests__/beat-register-release-guards.test.ts | 5 | 0 | uncertain |
| server/src/external/org/__tests__/beat-register-release.test.ts | 14 | 4 | uncertain |
| server/src/external/org/__tests__/beat-register.test.ts | 12 | 0 | module_anchored |
| server/src/external/org/__tests__/confusables.test.ts | 5 | 5 | - |
| server/src/external/org/__tests__/countersign-edit.hardening.test.ts | 11 | 11 | - |
| server/src/external/org/__tests__/countersign-edit.test.ts | 11 | 11 | - |
| server/src/external/org/__tests__/countersign.test.ts | 13 | 0 | uncertain |
| server/src/external/org/__tests__/cron.test.ts | 8 | 0 | module_anchored |
| server/src/external/org/__tests__/decision-log-countersigned-sample.test.ts | 2 | 2 | - |
| server/src/external/org/__tests__/decision-record-evidence.test.ts | 17 | 17 | - |
| server/src/external/org/__tests__/decisions-countersign-note.test.ts | 8 | 8 | - |
| server/src/external/org/__tests__/decisions-hardening-round2.test.ts | 4 | 4 | - |
| server/src/external/org/__tests__/decisions-hardening.test.ts | 14 | 14 | - |
| server/src/external/org/__tests__/decisions-hardening.text-rules.test.ts | 8 | 8 | - |
| server/src/external/org/__tests__/decisions-limits-closeout.test.ts | 9 | 9 | - |
| server/src/external/org/__tests__/decisions-lock.test.ts | 18 | 0 | uncertain |
| server/src/external/org/__tests__/decisions-rejected.test.ts | 17 | 17 | - |
| server/src/external/org/__tests__/evidence-line-quote.test.ts | 11 | 11 | - |
| server/src/external/org/__tests__/evidence-pointer-forms.test.ts | 12 | 12 | - |
| server/src/external/org/__tests__/file-read-write.test.ts | 16 | 4 | uncertain |
| server/src/external/org/__tests__/file-write-decisions-lock.test.ts | 7 | 0 | uncertain |
| server/src/external/org/__tests__/file-write-resolved-freeze.test.ts | 1 | 1 | - |
| server/src/external/org/__tests__/last-run.test.ts | 13 | 2 | module_anchored |
| server/src/external/org/__tests__/lead-doc-read.test.ts | 6 | 6 | - |
| server/src/external/org/__tests__/lead-question-threads.test.ts | 13 | 0 | module_anchored |
| server/src/external/org/__tests__/no-leadsroot-file-put.test.ts | 7 | 7 | - |
| server/src/external/org/__tests__/no-legacy-org-reads.test.ts | 5 | 5 | - |
| server/src/external/org/__tests__/org-chart-lookup.test.ts | 10 | 10 | - |
| server/src/external/org/__tests__/org-chart.test.ts | 13 | 13 | - |
| server/src/external/org/__tests__/proposed-entry-format.adversarial.test.ts | 14 | 14 | - |
| server/src/external/org/__tests__/proposed-entry-format.test.ts | 16 | 16 | - |
| server/src/external/org/__tests__/reject-hardening.test.ts | 4 | 4 | - |
| server/src/external/org/__tests__/reject.test.ts | 13 | 13 | - |
| server/src/external/org/__tests__/routes.test.ts | 10 | 10 | - |
| server/src/external/org/__tests__/symlink-lock-unification.test.ts | 3 | 0 | module_anchored |
| server/src/external/org/__tests__/two-process-lock.test.ts | 3 | 0 | uncertain |
| server/src/external/org/__tests__/usage.test.ts | 13 | 0 | module_anchored |
| server/src/external/org/assistant-page-view.test.ts | 2 | 2 | - |
| server/src/external/org/beat-effect-audit-read.test.ts | 5 | 0 | module_anchored |
| server/src/external/org/beat-steps-read.test.ts | 12 | 0 | module_anchored |
| server/src/external/org/domains.test.ts | 5 | 5 | - |
| server/src/external/org/legacy-write-freeze.test.ts | 2 | 2 | - |
| server/src/external/org/operator-guard-wiring.test.ts | 2 | 2 | - |
| server/src/external/org/trust-run.test.ts | 4 | 4 | - |
| server/src/external/phase-task-launch.test.ts | 13 | 0 | uncertain |
| server/src/external/pr-status/routes.test.ts | 4 | 0 | module_anchored |
| server/src/external/preview/__tests__/custom-profile.test.ts | 6 | 6 | - |
| server/src/external/preview/__tests__/routes.test.ts | 13 | 13 | - |
| server/src/external/project-patch-route.test.ts | 7 | 0 | module_anchored |
| server/src/external/routes.backlog.test.ts | 9 | 9 | - |
| server/src/external/routes.column.test.ts | 9 | 0 | module_anchored |
| server/src/external/routes.delete-cascade.test.ts | 5 | 0 | uncertain |
| server/src/external/routes.description-length-cap.test.ts | 3 | 0 | module_anchored |
| server/src/external/routes.edit-fields.test.ts | 25 | 1 | module_anchored |
| server/src/external/routes.fixnow-triage-link.test.ts | 3 | 3 | - |
| server/src/external/routes.launch-cwd-quote.test.ts | 1 | 1 | - |
| server/src/external/routes.launch-dryrun.test.ts | 5 | 0 | module_anchored |
| server/src/external/routes.launch-newplain-resume.test.ts | 4 | 0 | module_anchored |
| server/src/external/routes.launch-resume-autonomy.test.ts | 3 | 0 | module_anchored |
| server/src/external/routes.launch-resume-description.test.ts | 6 | 0 | module_anchored |
| server/src/external/routes.lead-fields-tag-filter-create.test.ts | 3 | 3 | - |
| server/src/external/routes.lead-fields-tag-filter-list.test.ts | 6 | 6 | - |
| server/src/external/routes.lead-fields-tag-filter-patch.test.ts | 8 | 8 | - |
| server/src/external/routes.live-session.test.ts | 8 | 0 | module_anchored |
| server/src/external/routes.reopen.test.ts | 12 | 0 | module_anchored |
| server/src/external/routes.task-state-patch.test.ts | 4 | 4 | - |
| server/src/external/routes.test.ts | 31 | 0 | module_anchored |
| server/src/external/routes.transcript-newplain-active-stays.test.ts | 5 | 0 | module_anchored |
| server/src/external/routes.transcript-newplain-idle.test.ts | 9 | 0 | module_anchored |
| server/src/external/run-config-route.test.ts | 9 | 0 | uncertain |
| server/src/external/run-config/__tests__/routes.test.ts | 7 | 0 | uncertain |
| server/src/external/runs/routes.test.ts | 11 | 11 | - |
| server/src/external/session-file/probe-route.test.ts | 10 | 10 | - |
| server/src/external/session-file/routes.assets.test.ts | 16 | 16 | - |
| server/src/external/session-file/routes.scoping.test.ts | 10 | 10 | - |
| server/src/external/session-file/routes.test.ts | 21 | 21 | - |
| server/src/external/session-info/routes.test.ts | 4 | 4 | - |
| server/src/external/session-info/subagent-transcript.routes.test.ts | 7 | 7 | - |
| server/src/external/shipslog-docs/__tests__/routes.test.ts | 4 | 0 | module_anchored |
| server/src/external/snapshot-clear-fence.test.ts | 2 | 0 | gate_or_hook |
| server/src/external/tasks/__tests__/fork.codex-runtime.test.ts | 4 | 0 | module_anchored |
| server/src/external/tasks/__tests__/fork.codextender.test.ts | 9 | 0 | module_anchored |
| server/src/external/tasks/__tests__/routes.create-cwd.test.ts | 8 | 8 | - |
| server/src/external/tasks/__tests__/routes.create-runtime.test.ts | 3 | 0 | module_anchored |
| server/src/external/tasks/__tests__/routes.patch-runtime.test.ts | 3 | 0 | module_anchored |
| server/src/external/tasks/__tests__/routes.test.ts | 14 | 0 | module_anchored |
| server/src/external/tasks/__tests__/title-validation.test.ts | 12 | 0 | module_anchored |
| server/src/external/tasks/wake-create.prune.test.ts | 4 | 4 | - |
| server/src/external/tasks/wake-create.test.ts | 16 | 16 | - |
| server/src/external/transcript/__tests__/routes.single-walk.test.ts | 7 | 0 | uncertain |
| server/src/external/transcript/__tests__/routes.test.ts | 6 | 0 | module_anchored |
| server/src/external/tree-route.test.ts | 12 | 0 | module_anchored |
| server/src/external/tree/__tests__/routes.test.ts | 5 | 0 | module_anchored |
| server/src/index.test.ts | 6 | 0 | module_anchored |
| server/src/lib/bind-errors.test.ts | 7 | 0 | module_anchored |
| server/src/lib/network-profile-sync.test.ts | 7 | 7 | - |
| server/src/lib/operator-route-guard.rotation.test.ts | 4 | 4 | - |
| server/src/lib/operator-route-guard.test.ts | 19 | 19 | - |
| server/src/lib/resolveHonoHost.precedence.test.ts | 8 | 8 | - |
| server/src/lib/resolveHonoHost.test.ts | 17 | 17 | - |
| server/src/lib/resolveNetworkProfile.test.ts | 11 | 11 | - |
| server/src/lib/resolveTailscaleIp.test.ts | 12 | 0 | module_anchored |
| server/src/lib/resolveTrustedOrigins.null-origin.test.ts | 5 | 5 | - |
| server/src/lib/resolveTrustedOrigins.own-origin.test.ts | 10 | 10 | - |
| server/src/lib/resolveTrustedOrigins.test.ts | 52 | 0 | module_anchored |
| server/src/live-test-gate.test.ts | 10 | 10 | - |
| server/src/middleware/error-handler.test.ts | 11 | 0 | module_anchored |
| server/src/routes/__tests__/org-approvals.guard.test.ts | 10 | 10 | - |
| server/src/routes/__tests__/org-approvals.hardening.test.ts | 7 | 7 | - |
| server/src/routes/__tests__/org-approvals.inflight.test.ts | 4 | 4 | - |
| server/src/routes/__tests__/org-approvals.leadwright.test.ts | 3 | 3 | - |
| server/src/routes/__tests__/org-approvals.rev.test.ts | 5 | 5 | - |
| server/src/routes/__tests__/org-approvals.test.ts | 10 | 10 | - |
| server/src/routes/__tests__/org-approvals.trust.test.ts | 5 | 5 | - |
| server/src/routes/__tests__/org-archived.test.ts | 13 | 13 | - |
| server/src/routes/__tests__/org-assistant-edit.leadwright.test.ts | 5 | 5 | - |
| server/src/routes/__tests__/org-assistant-edit.test.ts | 12 | 12 | - |
| server/src/routes/__tests__/org-assistant.skill.test.ts | 10 | 10 | - |
| server/src/routes/__tests__/org-assistant.test.ts | 8 | 8 | - |
| server/src/routes/__tests__/org-charter-write.test.ts | 7 | 3 | uncertain |
| server/src/routes/__tests__/org-cli-read-gate.test.ts | 10 | 10 | - |
| server/src/routes/__tests__/org-decisions-countersign.test.ts | 5 | 0 | uncertain |
| server/src/routes/__tests__/org-docs.test.ts | 10 | 3 | module_anchored |
| server/src/routes/__tests__/org-exclusive.test.ts | 4 | 4 | - |
| server/src/routes/__tests__/org-inventory.test.ts | 5 | 4 | module_anchored |
| server/src/routes/__tests__/org-leads-beat-register-release.test.ts | 7 | 7 | - |
| server/src/routes/__tests__/org-leads-staleness-register.test.ts | 8 | 8 | - |
| server/src/routes/__tests__/org-learning-lines.test.ts | 11 | 11 | - |
| server/src/routes/__tests__/org-learnings.fold.test.ts | 9 | 9 | - |
| server/src/routes/__tests__/org-learnings.leadwright.test.ts | 3 | 3 | - |
| server/src/routes/__tests__/org-learnings.test.ts | 5 | 5 | - |
| server/src/routes/__tests__/org-messages.test.ts | 11 | 11 | - |
| server/src/routes/__tests__/org-skill-write.leadwright.test.ts | 3 | 3 | - |
| server/src/routes/__tests__/org-skill-write.test.ts | 9 | 9 | - |
| server/src/routes/__tests__/org-threads.test.ts | 7 | 1 | module_anchored |
| server/src/routes/__tests__/org-watch.items.test.ts | 13 | 13 | - |
| server/src/routes/__tests__/org-watch.test.ts | 16 | 16 | - |
| server/src/routes/__tests__/org-watcher-answer-file.test.ts | 3 | 3 | - |
| server/src/routes/__tests__/org-work-proposal.test.ts | 4 | 4 | - |
| server/src/routes/__tests__/org.test.ts | 11 | 11 | - |
| server/src/routes/campaigns-readiness.test.ts | 6 | 0 | module_anchored |
| server/src/routes/campaigns.attached-run.test.ts | 7 | 0 | module_anchored |
| server/src/routes/campaigns.dismiss.test.ts | 8 | 0 | module_anchored |
| server/src/routes/campaigns.events.test.ts | 3 | 3 | - |
| server/src/routes/campaigns.test.ts | 15 | 15 | - |
| server/src/routes/campaigns.worktree.test.ts | 22 | 22 | - |
| server/src/routes/codex-models.test.ts | 11 | 11 | - |
| server/src/routes/codextender-models.test.ts | 10 | 0 | module_anchored |
| server/src/routes/diagnostics.app-version.test.ts | 5 | 5 | - |
| server/src/routes/diagnostics.cli-context.test.ts | 6 | 6 | - |
| server/src/routes/diagnostics.leadwright-checkout.test.ts | 2 | 0 | module_anchored |
| server/src/routes/diagnostics.plugin-version.test.ts | 3 | 3 | - |
| server/src/routes/grade.test.ts | 6 | 6 | - |
| server/src/routes/org-assistant-wizard.hardening.test.ts | 10 | 10 | - |
| server/src/routes/org-assistant-wizard.skill.test.ts | 13 | 13 | - |
| server/src/routes/org-assistant-wizard.test.ts | 9 | 9 | - |
| server/src/routes/org-inventory-composite.test.ts | 9 | 9 | - |
| server/src/routes/profiles.test.ts | 4 | 4 | - |
| server/src/routes/projects.test.ts | 17 | 3 | module_anchored |
| server/src/routes/readiness.test.ts | 5 | 5 | - |
| server/src/routes/reminder-mail.test.ts | 13 | 13 | - |
| server/src/routes/reminders.test.ts | 19 | 17 | module_anchored |
| server/src/routes/settings.test.ts | 16 | 11 | module_anchored |
| server/src/routes/stack-profiles.test.ts | 7 | 7 | - |
| server/src/routes/terminal-appearance.test.ts | 2 | 2 | - |
| server/src/routes/triage-cli-routes.test.ts | 7 | 7 | - |
| server/src/routes/triage.board-open-only.test.ts | 3 | 3 | - |
| server/src/routes/triage.outbox-union.test.ts | 6 | 0 | uncertain |
| server/src/routes/triage.promote-description-cap.test.ts | 3 | 0 | module_anchored |
| server/src/routes/triage.promote-phase.test.ts | 1 | 0 | module_anchored |
| server/src/routes/triage.promote-runtime.test.ts | 4 | 0 | module_anchored |
| server/src/routes/triage.recovery-api.test.ts | 4 | 0 | module_anchored |
| server/src/routes/triage.revisit.test.ts | 6 | 0 | module_anchored |
| server/src/terminal/backpressure-telemetry.test.ts | 16 | 0 | module_anchored |
| server/src/terminal/boot-wipe.test.ts | 6 | 0 | module_anchored |
| server/src/terminal/create-node-pty-spawn-fn.test.ts | 2 | 0 | module_anchored |
| server/src/terminal/cuf-stale-cell-repro.test.ts | 4 | 4 | - |
| server/src/terminal/embedded-terminal-convert-eol.test.ts | 4 | 4 | - |
| server/src/terminal/headless-mirror-cursor-visibility.test.ts | 6 | 0 | module_anchored |
| server/src/terminal/headless-mirror.fixture.test.ts | 4 | 0 | uncertain |
| server/src/terminal/headless-mirror.test.ts | 7 | 0 | module_anchored |
| server/src/terminal/headless-mirror.visible-text.test.ts | 4 | 0 | uncertain |
| server/src/terminal/headless-probe.test.ts | 7 | 0 | module_anchored |
| server/src/terminal/idle-heartbeat-composition.test.ts | 1 | 0 | uncertain |
| server/src/terminal/idle-reaper.test.ts | 9 | 0 | module_anchored |
| server/src/terminal/image-paste.test.ts | 22 | 22 | - |
| server/src/terminal/pty-env-flicker.test.ts | 22 | 1 | module_anchored |
| server/src/terminal/pty-manager-flush-preserve.test.ts | 5 | 0 | uncertain |
| server/src/terminal/pty-manager-live-snapshot.test.ts | 16 | 0 | uncertain |
| server/src/terminal/pty-manager-watchdog.test.ts | 8 | 0 | uncertain |
| server/src/terminal/pty-manager.assistant-session.test.ts | 13 | 13 | - |
| server/src/terminal/pty-manager.backpressure-notice.test.ts | 5 | 0 | uncertain |
| server/src/terminal/pty-manager.codex-env.test.ts | 2 | 0 | uncertain |
| server/src/terminal/pty-manager.create-gate.test.ts | 5 | 5 | - |
| server/src/terminal/pty-manager.force-redraw.test.ts | 8 | 8 | - |
| server/src/terminal/pty-manager.hadPriorWriter.test.ts | 10 | 10 | - |
| server/src/terminal/pty-manager.idle-attachment.test.ts | 4 | 0 | uncertain |
| server/src/terminal/pty-manager.last-input.test.ts | 4 | 4 | - |
| server/src/terminal/pty-manager.shell-stopped-marker.test.ts | 6 | 0 | uncertain |
| server/src/terminal/pty-manager.test.ts | 33 | 31 | uncertain |
| server/src/terminal/pty-mirror-integration.test.ts | 7 | 0 | uncertain |
| server/src/terminal/pty-raw-write.test.ts | 5 | 5 | - |
| server/src/terminal/pty-replay-attach-detach.test.ts | 11 | 0 | uncertain |
| server/src/terminal/pty-scrollback-integration.test.ts | 10 | 0 | uncertain |
| server/src/terminal/pty-write-chunker.ondone.test.ts | 5 | 5 | - |
| server/src/terminal/pty-write-chunker.test.ts | 11 | 2 | module_anchored |
| server/src/terminal/replay-snapshot.test.ts | 18 | 0 | module_anchored |
| server/src/terminal/resync-gate.test.ts | 7 | 0 | module_anchored |
| server/src/terminal/scrollback-store-sweep-grouping.test.ts | 4 | 0 | uncertain |
| server/src/terminal/scrollback-store.test.ts | 42 | 42 | - |
| server/src/terminal/snapshot-parser-resync.test.ts | 12 | 12 | - |
| server/src/terminal/snapshot-preserve.test.ts | 12 | 0 | module_anchored |
| server/src/terminal/snapshot-store.test.ts | 35 | 0 | uncertain |
| server/src/terminal/snapshot-tmp-sweep.test.ts | 12 | 0 | module_anchored |
| server/src/terminal/spawn-env.test.ts | 6 | 6 | - |
| server/src/terminal/terminal-reset.test.ts | 3 | 0 | uncertain |
| server/src/terminal/terminal-spawn-failure.test.ts | 7 | 0 | uncertain |
| server/src/terminal/ws-backpressure-envelope.test.ts | 6 | 0 | module_anchored |
| server/src/terminal/ws-heartbeat-reap-integration.test.ts | 1 | 0 | module_anchored |
| server/src/terminal/ws-heartbeat.test.ts | 17 | 0 | module_anchored |
| server/src/terminal/ws-replay-disk-fallback.test.ts | 4 | 0 | uncertain |
| server/src/terminal/ws-resync.test.ts | 12 | 0 | module_anchored |
| server/src/terminal/ws-upgrade-handler.codex-env.test.ts | 2 | 0 | uncertain |
| server/src/terminal/ws-upgrade-handler.codex-flip.test.ts | 9 | 0 | module_anchored |
| server/src/terminal/ws-upgrade-handler.detach.test.ts | 4 | 0 | module_anchored |
| server/src/terminal/ws-upgrade-handler.parse.test.ts | 15 | 0 | module_anchored |
| server/src/terminal/ws-upgrade-handler.replay-teardown.test.ts | 2 | 0 | module_anchored |
| server/src/terminal/ws-upgrade-handler.test.ts | 11 | 0 | module_anchored |
| server/src/test/backlog-states-mirror.test.ts | 1 | 1 | - |
| server/src/test/build-assets.test.ts | 6 | 0 | gate_or_hook |
| server/src/test/central-data-default.extra.test.ts | 13 | 13 | - |
| server/src/test/central-data-default.test.ts | 16 | 16 | - |
| server/src/test/ci-action-pinning-posture.test.ts | 13 | 0 | gate_or_hook |
| server/src/test/claim-record-lock-callsites-sync.test.ts | 2 | 0 | gate_or_hook |
| server/src/test/deploy-detach.test.ts | 11 | 0 | gate_or_hook |
| server/src/test/deploy-swap-contract.test.ts | 12 | 0 | gate_or_hook |
| server/src/test/env-file-loading.test.ts | 7 | 3 | gate_or_hook |
| server/src/test/event-test-counts-executed.test.ts | 6 | 6 | - |
| server/src/test/gitignore-decision-drops-tracking.test.ts | 3 | 0 | gate_or_hook |
| server/src/test/hono-cve-floor.test.ts | 2 | 2 | - |
| server/src/test/hono-request-path-hardening.test.ts | 4 | 4 | - |
| server/src/test/intent-report-mirror-sync.test.ts | 1 | 1 | - |
| server/src/test/mission-context-review-type-widening.test.ts | 2 | 2 | - |
| server/src/test/mission-context-types-parser.test.ts | 11 | 11 | - |
| server/src/test/mission-context-types-sync.test.ts | 6 | 6 | - |
| server/src/test/mission-runlive-doc-parity.test.ts | 2 | 2 | - |
| server/src/test/no-cross-package-imports.test.ts | 8 | 0 | gate_or_hook |
| server/src/test/no-direct-python-spawn.test.ts | 4 | 0 | gate_or_hook |
| server/src/test/no-indirect-python-spawn.test.ts | 7 | 0 | gate_or_hook |
| server/src/test/no-shell-true-spawn.test.ts | 3 | 0 | gate_or_hook |
| server/src/test/project-data-dir-invariant.test.ts | 2 | 2 | - |
| server/src/test/run-tests-mirror-sync.test.ts | 2 | 2 | - |
| server/src/test/session-info-types-sync.test.ts | 3 | 3 | - |
| server/src/test/shipslog-docs-mirror-sync.test.ts | 1 | 0 | gate_or_hook |
| server/src/test/spa-fallback.test.ts | 8 | 3 | gate_or_hook |
| server/src/test/stack-profiles-contract.test.ts | 11 | 11 | - |
| server/src/test/static-delivery.test.ts | 12 | 12 | - |
| server/src/test/task-editability-mirror.test.ts | 8 | 0 | gate_or_hook |
| server/src/test/task-states-mirror.test.ts | 4 | 4 | - |
| server/src/test/terminal-ws-contract-sync.test.ts | 3 | 0 | gate_or_hook |
| server/src/test/win32-spawn-mirror-parity.test.ts | 9 | 0 | gate_or_hook |
| server/src/test/ws-cve-floor.test.ts | 2 | 2 | - |
| server/src/types/action-schema-sync.test.ts | 1 | 0 | gate_or_hook |
| server/src/types/leadwright-beat-step.test.ts | 12 | 2 | uncertain |
| server/src/types/leadwright-schema-drift.test.ts | 14 | 1 | uncertain |
| server/src/types/leadwright-vendor-revision.test.ts | 3 | 3 | - |
| server/src/types/org-assistant-edit-schema-sync.test.ts | 2 | 2 | - |
| server/src/types/org-assistant-schema-sync.test.ts | 1 | 1 | - |
| server/src/types/org-assistant-wizard-schema-sync.test.ts | 1 | 1 | - |
| server/src/types/org-inventory-schema-sync.test.ts | 2 | 2 | - |
| server/src/types/org-items-schema-sync.test.ts | 2 | 2 | - |
| server/src/types/org-learnings-schema-sync.test.ts | 1 | 1 | - |
| server/src/types/org-schema-sync.test.ts | 2 | 1 | gate_or_hook |
| server/src/types/org-skill-write-schema-sync.test.ts | 1 | 1 | - |
| server/src/types/org-watch-schema-sync.test.ts | 1 | 1 | - |
| server/src/types/triage-schema-sync.test.ts | 2 | 2 | - |
| scripts/ci/tests/test_accepted_risks_ci_wiring.py | 5 | 0 | gate_or_hook |
| scripts/ci/tests/test_accepted_risks_cli_contract.py | 11 | 0 | gate_or_hook |
| scripts/ci/tests/test_accepted_risks_ignorefile_shape.py | 1 | 0 | gate_or_hook |
| scripts/ci/tests/test_accepted_risks_repo_invariants.py | 2 | 0 | gate_or_hook |
| scripts/ci/tests/test_accepted_risks_vendored.py | 6 | 0 | gate_or_hook |
| scripts/ci/tests/test_anti_ratchet_check.py | 3 | 0 | gate_or_hook |
| scripts/ci/tests/test_bloat_gate_fail_closed.py | 22 | 0 | gate_or_hook |
| scripts/ci/tests/test_bootstrapper_ci_job.py | 10 | 0 | gate_or_hook |
| scripts/ci/tests/test_bootstrapper_ci_schedule.py | 7 | 0 | gate_or_hook |
| scripts/ci/tests/test_config_new_place.py | 15 | 15 | - |
| scripts/ci/tests/test_iterate_ledger_citations.py | 2 | 0 | gate_or_hook |
| scripts/ci/tests/test_layer_promotion.py | 23 | 23 | - |
| scripts/ci/tests/test_pr_review_decision_log.py | 5 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_dismiss.py | 27 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_dismiss_calls.py | 16 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_fail_closed.py | 11 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_filter.py | 9 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_forged_boundary.py | 10 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_fork_trust.py | 12 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_generated.py | 14 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_generated_collisions.py | 15 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_gh.py | 26 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_lib.py | 22 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_model_policy.py | 15 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_openrouter.py | 15 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_orchestration.py | 13 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_orchestration_diff_filtering.py | 8 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_prompt_template.py | 16 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_render.py | 28 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_safe_path.py | 18 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_sanitiser.py | 9 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_script.py | 8 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_sensitive_paths_sync.py | 2 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_sink_discipline.py | 3 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_stage2_decide.py | 7 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_stage2_verdict.py | 13 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_stale_verdicts.py | 12 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_truncation.py | 14 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_vendor_pins.py | 4 | 0 | gate_or_hook |
| scripts/ci/tests/test_pr_review_workflow_shape.py | 18 | 0 | gate_or_hook |
| scripts/ci/tests/test_promote_fr_layers_pr_review_fixes.py | 7 | 7 | - |
| scripts/ci/tests/test_promote_fr_layers_real_collector_smoke.py | 2 | 2 | - |
| scripts/ci/tests/test_promote_fr_layers_round5_fixes.py | 6 | 6 | - |
| scripts/ci/tests/test_promote_fr_layers_run.py | 5 | 5 | - |
| scripts/ci/tests/test_promote_fr_layers_safety.py | 6 | 6 | - |
| scripts/ci/tests/test_semgrep_channels_scanner.py | 10 | 0 | gate_or_hook |
| scripts/ci/tests/test_semgrep_ignore_matcher.py | 5 | 0 | gate_or_hook |
| scripts/ci/tests/test_semgrep_inline_suppressions.py | 5 | 0 | gate_or_hook |
| scripts/ci/tests/test_semgrep_ratchet_integrity.py | 7 | 0 | gate_or_hook |
| scripts/ci/tests/test_semgrep_scan_scope.py | 3 | 0 | gate_or_hook |
| scripts/ci/tests/test_workflow_token_permissions.py | 7 | 0 | gate_or_hook |

## Test files skipped because an open pull request changes them

56 test files, taken from the complete file lists of pull requests 713, 715 and 716 on 9 December 2026 (19 of them are new in a pull request and not yet in this tree, marked `new`). None of them was edited here.

| test file | pull request |
|---|---|
| client/e2e/flows/113-mobile-shell.spec.ts | 716 |
| client/e2e/flows/116-board-phone.spec.ts | 716 |
| client/e2e/flows/117-board-desk.spec.ts | 716 |
| client/e2e/flows/118-shipslog-projects.spec.ts (new) | 713 |
| client/e2e/flows/118b-inbox-touch-type.spec.ts | 713 |
| client/e2e/flows/119-shared-elements.spec.ts (new) | 716 |
| client/e2e/flows/119-triage-devices.spec.ts (new) | 715 |
| client/e2e/flows/119b-triage-phone-writes.spec.ts (new) | 715 |
| client/e2e/flows/119c-triage-tablet-actions.spec.ts (new) | 715 |
| client/e2e/flows/90-phone-responsive.spec.ts | 716 |
| client/e2e/flows/A16-ships-log.spec.ts | 713 |
| client/e2e/flows/A16b-shipslog-documents-panel.spec.ts | 713 |
| client/e2e/flows/A20-mobile-visual-fixes.spec.ts | 716 |
| client/e2e/flows/mobile-triage-spacing-filters.spec.ts | 715 |
| client/e2e/flows/project-delete-cascade.spec.ts | 713 |
| client/e2e/flows/tablet-mobile-polish.spec.ts | 716 |
| client/e2e/flows/triage-card-block-display.spec.ts | 715 |
| client/e2e/flows/triage-deferred-envelope.spec.ts | 715 |
| client/e2e/flows/triage-fixnow-task.spec.ts | 715 |
| client/e2e/flows/triage-polish-r3.spec.ts | 715 |
| client/e2e/flows/triage-redesign.spec.ts | 715 |
| client/e2e/flows/triage-restyle.spec.ts | 715 |
| client/src/components/common/FormDialog.test.tsx | 713, 716 |
| client/src/components/external/ConfirmDeleteDialog.test.tsx | 716 |
| client/src/components/external/CreateControls.phone.test.tsx (new) | 716 |
| client/src/components/external/CreateMenuSplitButton.test.tsx | 716 |
| client/src/components/external/ProjectLogCard.test.tsx | 713 |
| client/src/components/external/sharedTouchBehaviour.test.tsx (new) | 716 |
| client/src/components/shipslog/CaptainsDrawer.test.tsx | 713 |
| client/src/components/shipslog/LogEntryList.test.tsx | 713 |
| client/src/components/shipslog/ScopedIteratePromptbox.test.tsx | 713 |
| client/src/components/shipslog/ShipsLogSpecsTabs.test.tsx | 713 |
| client/src/components/triage/TriageActionDialogs.test.tsx (new) | 715 |
| client/src/components/triage/TriageDetailActions.test.tsx (new) | 715 |
| client/src/components/triage/TriageDetailFileDialog.test.tsx (new) | 715 |
| client/src/components/triage/TriageDetailHeader.test.tsx | 715 |
| client/src/components/triage/TriageDetailModal.late-write.test.tsx (new) | 715 |
| client/src/components/triage/TriageDetailModal.test.tsx | 715 |
| client/src/components/triage/TriageDismissDialog.test.tsx (new) | 715 |
| client/src/components/triage/TriageItemRow.test.tsx | 715 |
| client/src/components/triage/TriagePills.test.tsx | 715 |
| client/src/components/triage/TriageQuickEdit.test.tsx | 715 |
| client/src/components/triage/TriageSnoozeSheet.test.tsx (new) | 715 |
| client/src/components/triage/TriageViewSheet.test.tsx (new) | 715 |
| client/src/components/triage/triageRowActions.test.ts (new) | 715 |
| client/src/components/triage/triageRowFocus.test.ts (new) | 715 |
| client/src/hooks/useTriage.pending.test.tsx (new) | 715 |
| client/src/pages/ProjectsPage.remove.test.tsx (new) | 713 |
| client/src/pages/ProjectsPage.test.tsx | 713 |
| client/src/pages/ShipsLogPage.test.tsx | 713 |
| client/src/pages/TriagePage.test.tsx | 715 |
| client/src/styles/on-photo-legibility.test.ts | 715, 716 |
| client/src/styles/touch-scope.test.ts (new) | 716 |
| client/src/styles/triage-rows.css.test.ts | 715 |
| client/src/test/create-cta-standard.test.ts | 713, 716 |
| client/src/test/shell-scroll-invariant.test.ts | 715 |

Tags in these files that the collector does not bind, left as they are (8):

- `client/e2e/flows/90-phone-responsive.spec.ts:61: // @covers FR-01.38`
- `client/e2e/flows/A20-mobile-visual-fixes.spec.ts:101: // @covers FR-01.38`
- `client/e2e/flows/tablet-mobile-polish.spec.ts:222: // @covers FR-01.38`
- `client/src/components/triage/TriageDetailHeader.test.tsx:1: // @covers FR-01.30`
- `client/src/components/triage/TriagePills.test.tsx:1: // @covers FR-01.30`
- `client/src/pages/ShipsLogPage.test.tsx:152: // @covers FR-01.51 — the guided front door + register-manually escape hatch`
- `client/src/pages/ShipsLogPage.test.tsx:193: // @covers FR-01.01 — trg-0f040744 finding 1: a failed projects load must`
- `client/src/pages/TriagePage.test.tsx:1: // @covers FR-01.30`

