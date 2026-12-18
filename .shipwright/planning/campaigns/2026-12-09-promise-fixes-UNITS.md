# Campaign units: Bugfixing minor Fixes (WebUI)

Repo: shipwright-webui. Campaign slug `promise-fixes` (the slug and this file name stay, because cards
and the campaign state refer to them; the title is "Bugfixing minor Fixes"). Source of every unit: the
requirements audit and the test chain of 9 December 2026 on main:
`.shipwright/planning/iterate/iterate-2026-12-09-webui-reqs/requirements-audit.md`
and `.shipwright/planning/iterate/iterate-2026-12-09-webui-chain/test-chain.md`.
Revised after the Opus plan review of 9 December 2026. Complexity floor for
every unit: medium. Units run serially from fresh `origin/main` in the order of
`depends_on`; no unit depends on another any more.

## Scope change of 17 December 2026

The operator cut the campaign to defect fixes and small usability fixes (W1, W2, W5, W6, W7, W8, W9).
Dropped, not postponed: W3 (requirement text follows the behaviour), W4 (candidate tests get a requirement, a
class or a listing) and W3b (split broad requirements). They are acceptance-criteria bookkeeping for the
1.0 gates; Shipwright 2.0 rebuilds that part, so the Shipwright units S1a, S1b and S1c are no longer awaited.
The questions W3 would have answered stay open in `requirements-audit.md`; nothing in this campaign changes
requirement text except where a unit says so.

## Outcome of 18 December 2026

- W6 merged as #770: the reviewer self-test now requires each of the three generated agent docs to be tracked or ignored by an exact root `.gitignore` rule.
- W5 resolved earlier by #735, no new change: the failure was an `afterEach` hook timeout in `server/src/core/triage-origin-async.test.ts`, not the `ticks > 0` assertion; 50 of 50 runs green under load, and six named mutations each fail the target test.
- W7 merged as #772.
- W8 merged as #773.
- W1 merged as #775: ADR `.shipwright/planning/adr/iterate-2026-12-17-terminal-history-snapshot-promises.md`, a partial reversal of ADR-088.
- W2 already resolved on main, not rebuilt: the ownership check runs inside the decisions lock (`countersign-core.ts` and `reject-core.ts`), with tests in `server/src/routes/__tests__/org-proposal-owner.test.ts`.
- W9 already resolved on main by #715, not rebuilt: `client/e2e/flows/triage-restyle.spec.ts` asserts tinted rows.
- W3, W4 and W3b dropped.

## Common

Re-read every cited path before relying on it (line numbers in the audit are
those of the spec before the 9 December runs). English only. Never satisfy a
gate with filler text. Do not change a `confirmed` intent element. A changed
criterion needs real Given/When/Then text. Where a gate blocks an honest
correction, stop and report it under "Not done". A change that weakens or drops
a promise needs a decision in the section "Decisions"; without one
the item stays unchanged and is reported. Worktree setup stages the
removal of `.shipwright/agent_docs/session_handoff.md` and `triage_inbox.md`
(decision 6c-6: the project does not commit these views); W6 (#770) is merged,
so the two views stay removed and no restore is needed.

## Decisions

Decided by the orchestrator on 9 December 2026 under the operator's delegation
("you decide what you can; I decide only what only I can") and reported to the
operator, who can veto any of them. Rule used: where code and text disagree,
the text follows the code unless the text states a safety, privacy or
permission promise, in which case the code is fixed; where it is unclear
whether a removal was deliberate, the unit checks the evidence (prototype, ADR,
commit) first and says which way it went.

- Text follows the code (W3, dropped on 17 December 2026; kept here as the record of the decision): `about-to-run`, `clear-shortcut`, `terminal-lifetime`, `claude-in-terminal`, `campaign-readonly`, `org-writes`, `mail-retry`, `lane-visibility`, `diagnostics-content` (drop the profile folder and sample commands), `double-promote` (repeat returns the same task; no duplicate task is created, which the unit verifies), `settings-safety` (list the settings kept today; restate the two-tab promise only for stores where a test or the code proves it), `resume-on-live` (Resume on an active task is intended because no reliable way exists to tell whether the task is active).
- Code is fixed (W1, W2, W7): `disabled-history`, `clear-history`, `snapshot-retention`, `countersign-gate`, `schema-version-upload` (refuse a newer format version), FR-01.19 (do not list gitignored files such as `.env` by default on remote access; the unit confirms today's behaviour first).
- Evidence first, then restore or reword (W8): `inbox-dismiss`, `pr-pill`, `launch-cancel` (default for launch-cancel: cancel on task change).
- Test rewrite (W9): `stale-e2e`.
- Judgement inside W1: switching history off writes nothing to disk and keeps the live in-memory restore for a running session.
- W1 as delivered (iterate-2026-12-17-terminal-history; decision record `.shipwright/planning/adr/iterate-2026-12-17-terminal-history-snapshot-promises.md`, veto path): this partly reverses ADR-088, which kept the screen snapshot regardless of history size, Clear and retention. Deleting an old snapshot after the retention period is irreversible by design. While history is off a snapshot from before the switch is not replayed (removed by retention); Clear takes effect on the next attach, open browser views are not wiped.

## Unit W1: Terminal history keeps its promises

Slug `terminal-history`. depends_on: none. Requirement FR-01.28 (spec lines
549, 551, 552 as of 9 December 2026).

### Scope

Three defects from the audit. Owning code: `server/src/terminal/index.ts`,
`pty-manager.ts`, `scrollback-store.ts`, `routes.ts`, `snapshot-store.ts`,
`ws-upgrade-handler.ts`. (1) History off (max bytes 0): the headless screen
copy and the snapshot store are switched on independently of the size limit
(`pty-manager.ts:411-412`, `index.ts:389-436`); no snapshot may be written.
Whether the live in-memory restore on reconnect to a running session stays is
a judgement call for the operator: default is to keep the live restore and
write nothing to disk. (2) Clear: the route deletes only the history logs
(`routes.ts:260-283`); deleting the snapshot file alone cannot work because the
live in-memory copy wins on attach (`ws-upgrade-handler.ts:192-203`) and is
written back on detach (`:708-721`, `pty-manager.ts:1033`). Also reset the live
mirror and call `snapshotStore.clear`. (3) Sweep: it skips active tasks and
tasks with a running terminal and returns early while history is off
(`index.ts:466-511`, `scrollback-store.ts:315, 346`); snapshots were kept on
purpose (`index.ts:338`, `385-387`, ADR-088), so write a decision record that
partly reverses ADR-088. Extend the wording of spec lines 551 and 552 to name
the snapshot, with Given/When/Then text; keep line 549.

### Acceptance criteria

- [ ] Given history is off, when a session produces output and a client attaches, then no snapshot file is written (test red today).
- [ ] Given a task whose terminal is not running, when the user clears terminal history, then the snapshot file is gone and the next attach replays nothing.
- [ ] Given a task whose terminal is running, when the user clears terminal history, then the next attach shows no screen content from before the clear, and a later detach does not write the old screen back.
- [ ] Given a snapshot older than the retention period of a task that is not active and has no running terminal, when the boot or daily sweep runs, then it is deleted, also when history is off; a younger one and one of an active task stay.
- [ ] A decision record states the partial reversal of ADR-088.

## Unit W2: Countersigning checks the assistant

Slug `countersign-gate`. depends_on: none. Requirement FR-01.71, criterion (C)
("every remaining write refuses a lead that is not one of Leadwright's
assistants", spec around lines 1529-1536).

### Scope

`POST /api/org/decisions/countersign` and `/reject` check no assistant
(`server/src/routes/org-writes.ts:74-104`; the file header calls this
intentional, lines 14-20: update it). The lead id comes from the request body:
check its format with `LEAD_ID_RE`, then check that it is in Leadwright's full
assistant list, archived ones included (the existing `requireChartLead`,
`routes/org-chart-lead-guard.ts:42-61`, uses the org chart and leaves archived
assistants out, `external/org/assistants-view.ts:14, 32-34`; use a variant over
all assistants). Do both before taking the decisions lock.

### Acceptance criteria

- [ ] Given a proposed decision of an unknown lead id, when a browser countersigns or rejects it, then the request is refused like every other browser write.
- [ ] Given a proposal of an archived assistant, when a browser countersigns or rejects it, then it still works.
- [ ] A malformed lead id is refused before the lock is taken.
- [ ] A known assistant countersigns and rejects as before.

## Unit W5: Flaky timing test

Slug `flaky-triage-origin`. depends_on: none.

### Scope

Status: resolved by #735, see Outcome of 18 December 2026.

`server/src/core/triage-origin-async.test.ts` (four tests). The main-branch CI
failed at commit 1d687ef7 on 9 December 2026; neither audit file records it, so
first cite the CI run and the failing test, or record "no evidence" and stop.
Likely suspects: the memoised repeat read (lines 81-90) and `ticks > 0` with a
1 ms interval (lines 92-100). Make them deterministic without loosening what
they assert.

### Acceptance criteria

- [ ] 50 repeats through F0's host pool next to a parallel suite pass.
- [ ] For each test, a named mutation (the guarded behaviour broken) still makes it fail.

## Unit W6: Reviewer self-test follows decision 6c-6

Slug `selftest-views`. depends_on: none.

### Scope

`scripts/ci/tests/test_pr_review_generated.py` pins the existence of
`.shipwright/agent_docs/session_handoff.md` and `triage_inbox.md` in the repo.
Decision 6c-6 (Shipwright `lib/local_views.py`) says projects do not commit
these two views, and worktree setup stages their removal when the repo's own
`.gitignore` covers them. The self-test is the stale side: fix it so it no
longer requires the files in the tree.

### Acceptance criteria

- [ ] Given a worktree where both files are removed from the index, then the self-test and the Reviewer Selftest check pass.

## Unit W7: Safety fixes in uploads and remote listing

Slug `upload-and-listing`. depends_on: none. Audit questions
`schema-version-upload` and FR-01.19.

### Scope

(a) Uploading an actions file with a newer format version is only warned
about: refuse it (find the upload route from the audit evidence; keep the
criterion). (b) FR-01.19: first confirm in code whether gitignored files are
listed by default when the app is reached remotely (the audit says they are);
if so, do not list them by default there and keep an explicit way to show them;
reword the criterion with Given/When/Then.

### Acceptance criteria

- [ ] Given an actions file with a newer format version, when it is uploaded, then it is refused with a clear message and nothing is stored.
- [ ] Given a remote request without the explicit show-ignored option, when files are listed, then gitignored files are not in the listing.
- [ ] Each has a test that fails on the old behaviour.

## Unit W8: Lost controls: restore or reword on evidence

Slug `lost-controls`. depends_on: none. Audit questions `inbox-dismiss`,
`pr-pill`, `launch-cancel`.

### Scope

For each: find out from the prototype, the ADRs, the changelog and the commit
that removed it whether the loss was deliberate. If not deliberate: restore
(Inbox: a dismiss control for a waiting question; Mission PR link: show open or
merged status; a pending automatic launch is cancelled on task change). If
deliberate: reword the criterion and cite the evidence. The report says which
way each went and why.

### Acceptance criteria

- [ ] Each item has a recorded evidence line and a recorded outcome.
- [ ] Each restored behaviour has a test that fails without the fix; each reworded criterion has Given/When/Then text.

## Unit W9: Rewrite the stale white-card end-to-end test

Slug `stale-e2e`. depends_on: none.

### Scope

The end-to-end test named for the white-card look still asserts cards that no
longer exist (audit `stale-e2e`). Rewrite it for the rows that exist now, or
remove it with the reason if the behaviour has a better test; keep the
criterion until then.

### Acceptance criteria

- [ ] The test asserts what the screen shows today and fails when that breaks.

## Related triage cards

`trg-8de744d4` (enumerate, mint and re-tag WebUI ACs at AC level) overlapped the dropped units W4 and W3b. No unit of this campaign mints or re-tags acceptance criteria, so there is nothing to coordinate.

## Review amendments (binding; they override the unit text where they differ)

From the Opus and the external (GPT, GLM) plan review of 9 December 2026.

- Spec lines 549-552 (FR-01.28): W1 owns every edit there.
- W1 tests: observe the snapshot directory on disk (listing after the action), not the store API, so mocking cannot pass. Cover the transition enabled to disabled, then output, detach and restart, checking logs and snapshots; clear wins against a pending snapshot write; the report says whether history that exists before switching off may still replay. The ADR-088 partial reversal and the irreversibility of deleting old snapshots are stated in the decision record and listed under "Decisions" (veto path).
- W2: the check applies to the lead recorded on the target proposal, not only to a body-supplied id; a body id that disagrees with the proposal's lead is refused; identity is the browser's claim (no authentication exists), and the decision record says so. Criteria are observable: refused requests leave the decision unchanged, also while the lock is held by another writer, and an unavailable assistant directory refuses.
- W6: both tracked deletions (or the index removals) are stated; verify from a clean checkout without local copies; name a failure case the revised self-test must still catch (broken reviewer generation).
- W7: "remote" means a request not from the loopback address (including proxied requests as the server classifies them today); the report states who can show ignored files; check direct read and download routes against FR-01.19 and say whether the requirement governs discovery only. If the audit is wrong and the default is already correct: evidence plus a passing characterization test, no behaviour change.
- W8: if evidence is inconclusive or conflicting, default is restore.
- W9: either a tested rewrite or a named replacement test that covers the retained criterion.
