# Classification table - webui decision log retention

Source: `.shipwright/agent_docs/decision_log.md` at origin/main 8a0710368 (932,183 bytes).
463 entries are parsed by the log's own parser (`### ADR-NNN` headings); 3 more `## ADR-` headings (045b, 065, 066) are legacy h2 entries the parser does not treat as entries and the tool cannot touch.
All 463 titles were read; 50 were read in full as retirement candidates; the other 413 are kept as decisions (no evidence of finished work, or they state a rule, a design choice or a security posture).
Method: evidence is read from the entry itself; in doubt = keep. A doubt review (model opus) read all 50 candidates and overrode 17; every override is applied.

## Retired (33)

| Entry | Class | Title | Evidence read from the entry |
|---|---|---|---|
| ADR-131 | split | NewIssueModal split into ModalShell + 3 mode-specific modals | Decision: 'See ADR-102. Split into NewIssueModal/ directory'; both baseline entries removed; Details link kept. |
| ADR-133 | split | TaskDetailHeader split into stable-props sub-components | Decision: 'Split into a 222-LOC composition-root shell plus 5 named sub-components'; baseline entry removed. |
| ADR-268 | split | Split 90-phone-responsive.spec.ts for bloat headroom; fix trg-9435df9d touch-safe hang | Decision: 'Extracted the up-band-guard test into 90c-...spec.ts' and dropped a hanging selector from one test; 'no bloat-baseline entry needed'. |
| ADR-368 | split | Extract lane palette and splitter key handlers to clear H1 bloat drift | Decision: 'Move the static lane metadata ... to boardColumnStyles.ts' and splitter handlers to useSplitterKeydown.ts; 'Behavior unchanged'. |
| ADR-419 | split | Condense re-export comment to stay at the size limit | Decision: 'Condense the re-export comment from three lines to two; no code change' to stay at 300 lines. |
| ADR-191 | baseline | Tighten bloat baseline ceiling for terminal/routes.ts (620 to 509) | Decision: 'Lower the routes.ts baseline entry current from 620 to 509'; 'Metadata-only edit'. |
| ADR-146 | wrap-up | Campaign C, C1: CLAUDE.md verification (Phase-0f organic outcome) | Decision: 'Reframe C1 as a Verification Iterate ... No edit to CLAUDE.md itself'; campaign sub-iterate outcome record. |
| ADR-223 | wrap-up | Playwright browser E2E for project-delete cascade | Decision: 'Add client/e2e/flows/project-delete-cascade.spec.ts'; Consequences: 'Test-only - no product behavior change'. |
| ADR-215 | wrap-up | Empirical Playwright coverage of both Grade render sites + absence | Decision: 'Extend 95-compliance-grade.spec.ts'; 'Test-only; no production change'. |
| ADR-238 | wrap-up | Single-session pipeline cross-surface E2E capstone (flow 99) | Decision: 'Added ...99-single-session-cross-surface-capstone.spec.ts'; 'No product code changed'; campaign W4 capstone. |
| ADR-267 | wrap-up | Assert the locked ProjectContextStrip, not a project select, on the phone drill-in New Task flow | Decision: 'Fix the test, not the component'; assertion changed to ProjectContextStrip; test-only. |
| ADR-128 | upkeep | Retroactively backfill work_completed events for 14 chore/docs commits | Decision: 'Backfill one work_completed event per missing commit via record_event.py'; historical event log fix. |
| ADR-172 | upkeep | Condense agent_docs (architecture.md + conventions.md) to ADR-anchored pointers | Decision: 'Collapse both Updates lists to one de-duplicated ADR-anchored line per change'; doc condensing. |
| ADR-176 | upkeep | Reconcile detective audit G2 + H1/H2 | Decision: g2_stoplist append, grandfather 2 files, tighten 3 baseline values; 'no runtime/UI/API behavior change'. |
| ADR-177 | upkeep | Reconcile post-v0.18.0 detective-audit findings B7/F5/G2 | Decision: 'F5 is a stale-local-main FALSE POSITIVE ... backfilled PR #124's event ... added scopes to g2_stoplist'; reconcile. |
| ADR-178 | upkeep | Document the automerge convention-impact drop in conventions.md (F5) | Decision: 'Add one bullet naming the run under conventions.md Convention Updates'; 'No code'. |
| ADR-181 | upkeep | Thorough guide.md correctness audit + package.json version align | Decision: 'Audited guide.md ... fixed drift ... bumped package.json version 0.1.0 -> 0.18.0'; 'cosmetic alignment'. |
| ADR-184 | upkeep | Reconcile detective-audit D3/G2/H1 (responsive iterates) | Decision: g2_stoplist append, amend two events, grandfather EmbeddedTerminal.tsx; 'No product code or runtime behaviour changed'. |
| ADR-210 | upkeep | BP-1 WebUI traceability backfill: classify all events + close NOT-VERIFIED FRs | Decision: 'Classify all 245 work events ... No webui code/tests changed'; compliance backfill, grade B to A. |
| ADR-211 | upkeep | WebUI compliance reformat + reconciliation to A (regenerate with current plugin) | Decision: 'Regenerate all compliance docs with the current plugin; reconcile the 12 unreconciled FRs'; compliance upkeep. |
| ADR-213 | upkeep | Light the Security dimension via AR-10 SARIF ingest (0 high/critical to A99) | Decision: 'Ingest the fresh scan via refresh_ci_security into ci-security.json + regenerate the dashboard'; data refresh. |
| ADR-232 | upkeep | Reconcile detective-audit B7/D3/G2/H1/H2 post-v0.21.0 | Decision: 'Data-only reconciliation. Backfill 3 events ... append scopes ... tighten 3 current LOC'. |
| ADR-292 | upkeep | Reconcile compliance findings B7/H1/H2/H6 | Rationale: 'Reconciliation is mechanical and data-only, no application code changed'; backfill, baseline entries, tightening. |
| ADR-325 | upkeep | Reconcile B7/G2/H1/H2 compliance findings | Decision: audit config restated, scopes added, file splits and 10 stale baseline values corrected; findings reconcile. |
| ADR-335 | upkeep | Reconcile B7/G2/I5 compliance findings | Decision: 'B7: backfilled an event. G2: added leadwright + a11y to g2_stoplist. I5: normalized every Basis cell'; 'No application code touched'. |
| ADR-352 | upkeep | Re-sync webui AGENTS.md with monorepo Codex operating contract | Decision: 'Replace webui's AGENTS.md content with the monorepo's current AGENTS.md verbatim'; 'no code or runtime behavior changed'. |
| ADR-369 | upkeep | Specs 55/80/80b stop depending on, and leaking, shared E2E state | Decision: 'Add helpers/board-fixture.ts; spec 55 uses seedTask ... 80/80b seed a board per test'; E2E fixture hygiene. |
| ADR-358 | upkeep | 35-no-chat-panel.spec.ts deletes its own fixture task; title-bar-full-bleed.spec.ts seeds its own | Decision: 'Wrap 35-no-chat-panel.spec.ts in try/finally + shared cleanupTask helper'; 'No production code changed'. |
| ADR-371 | upkeep | Add pr-review to g2_stoplist | Decision: 'Add pr-review to g2_stoplist in audit_config.json'; 'No product behavior changed'. |
| ADR-377 | upkeep | Reconcile four open compliance findings at their causes | Decision: 'Backfill three work_completed events; extract openTerminalLink ...; regenerate the manifest'; reconcile. |
| ADR-381 | upkeep | Reconcile G2 and H1 by config and extraction; defer D1/D-layer to the refresh flow | Decision: 'Added the two scopes to g2_stoplist and split the files'; reconcile of audit findings. |
| ADR-430 | upkeep | Reconcile D-layer, D1, H1, H2 compliance findings | Decision: 'Split the Fix-now tests ... tighten the TriagePage baseline to 261 ... staging real executed evidence'; reconcile. |
| ADR-323 | upkeep | Tagging backfill: 32/32 FRs bound, coverage 15.75% -> 31.97% | Decision: 'Two comment-only passes' tagging tests with @covers; 'Zero tests deleted/weakened'. |

## Candidates kept after the doubt review (17)

| Entry | Proposed class | Title | Why it stays a decision |
|---|---|---|---|
| ADR-124 | split | InboxPage split into sections + useInboxData hook (Campaign C — C7) | states the TanStack zero-arg wrapper contract and a rejected alternative that guards it; no Details link |
| ADR-125 | split | Campaign C / C5 — EmbeddedTerminal.tsx split into shell + extracted modules | design constraints (imperative selection helper, test-only version pin) still apply; no Details link |
| ADR-126 | split | Split BubbleTranscript.tsx into stable-props sub-modules (Campaign C, C3) | Rejected guards: no new memo boundaries; legacy primitives must stay (5+ consumers); no Details link |
| ADR-436 | split | Split instantKey out of event-log-assemble.ts | Rejected field states a size rule: do not trim lines to reach 300 |
| ADR-360 | wrap-up | Close 3 open Tier-1 phase-quality FAILs (design C1/D1, iterate W3) | sets convention: screens.md/user-flow.md are the durable UI reference; retroactive design event |
| ADR-090 | wrap-up | Post-campaign E2E verification matrix for headless-terminal-refactor (Iterate D — test-only authorship) | holds a prohibition (no production instrumentation) and a deferred CI follow-up recorded nowhere else |
| ADR-132 | wrap-up | C5 EmbeddedTerminal-split E2E backfill (auto-execute + ptyReused regression fence) | test-authoring rule: wait for the first ready before clicking (lazy-loaded terminal) |
| ADR-119 | upkeep | Phase 0f: clear F4-F7 ADR-bloat / arch-marker / CLAUDE.md hygiene | Rejected guards DO-NOT guard 22; Details link points at another ADR's file |
| ADR-179 | upkeep | README leads with production single-process install | user decision on docs shape: compact README plus deep-link |
| ADR-182 | upkeep | Correct stale .webui/ path in live spec (post-v0.17.0 rename) | states a rule: fix the source not the generated artifact; historical records must not be rewritten |
| ADR-198 | upkeep | Beta branding + issue templates + server typecheck script | choice among options: YAML issue forms, blank issues off, locked Beta maturity |
| ADR-214 | upkeep | Reconcile detective-audit B7/D3/G2/H2 post-v0.21.0 | only record of the reconcile doctrine and the amend-the-origin-event trap |
| ADR-217 | upkeep | Clear OSV/Scorecard dependency advisories via lockfile-only bumps | dependency and security posture: no --force, no major bumps for dev-only advisories |
| ADR-337 | upkeep | Move FR-01.31/33/35 provenance notes after their bullets so spec_parser recognizes their existing acceptance criteria | rule for spec.md authors: provenance notes go after the bullets (parser adjacency) |
| ADR-370 | upkeep | E2E specs follow the current product surface; the full isolated run is green | Rejected guards: do not skip/quarantine failing specs; records deliberate coverage loss |
| ADR-414 | upkeep | Reconcile B7, G2, H1 and I5 audit findings | latest statement of the reconcile rule: extract rather than raise baselines, backfill rather than exclude |
| ADR-306 | upkeep | Log every PR-review decision, not just unknown ones (webui port) | class wrong: CI gate output change plus raised baseline exception, safety posture (scrubbed, bounded) |
