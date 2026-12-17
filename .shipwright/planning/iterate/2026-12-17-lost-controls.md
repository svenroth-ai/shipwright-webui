# Iterate Spec: lost-controls

- **Run ID:** iterate-2026-12-17-lost-controls
- **Type:** change
- **Complexity:** medium (campaign floor; the classifier estimated small)
- **Status:** draft
- **Campaign:** promise-fixes ("Bugfixing minor Fixes"), unit W8

## Goal
Three controls promised by the spec are no longer in the app. For each, the loss is checked against the prototype, the ADRs, the changelog and the removing commit, an outcome is recorded, and (default when the evidence is inconclusive or conflicting: restore) the behaviour is brought back with a test that fails without it.

## Evidence and outcome (recorded per item)

| Item | Evidence | Outcome |
|---|---|---|
| `inbox-dismiss` | For deliberate: commit ebf826e51 (2026-04-22, iterate 3.7d-b3) removed the AskUserQuestion Dismiss button; its test says "v2 decision #2: answer POST + dismiss removed" and still sits in `InboxPage.test.tsx`; the 2026-05-15 text-question iterate and the A19 hand-off rule (FR-01.63) keep session rows read-only; the signed-off prototype's final inbox model (`inbox-model.js`) offers Dismiss only for lead questions. Against: "v2 decision #2" is cited in no ADR, changelog line or decision log entry; spec FR-01.04 still promises "a dismiss action" for this row; the server route `POST /api/external/inbox/:toolUseId/dismiss`, its client hook `useDismissInboxItem` and the `dismissedToolUseIds` store field were kept for exactly this kind (the 2026-05-15 spec says "the dismiss endpoint stay AUQ-only"); the prototype parity table calls the difference "DIFFERENT", not "invented"; the lead-question Dismiss was added back in 2026-09 (ADR iterate-2026-09-01-lead-question-inbox). | Removal was deliberate in 3.7d-b3 but undocumented; the promise stands (operator decision: keep the restore). Conflicting evidence, so restore (unit rule). Scope: the `ask_tool` kind only (the only kind the server route can dismiss). Text questions stay without Dismiss (their spec line says so on purpose). |
| `pr-pill` | Commit 7f14049e5 (2026-08-13, #366) retired the Transcript sub-tab; its decision log says `PrLinkCard` was "kept as a tested, still-correct component ... rather than deleted" - the pill went unmounted as a side effect, not by decision. Mission shows only the delivery state recorded from the run (merged / pending merge / unknown), never the live Open / Merged / Closed / Draft the spec promises, and the artifact panel's "Pull request" row has no status. | Not deliberate: restore on the Mission PR links (artifact panel row, run-result delivery row). The criterion's surface is reworded from the retired transcript card to the Mission link. |
| `launch-cancel` | `TaskDetailPage.tsx` comment: the explicit page-unmount cancel was dropped because React 19 StrictMode broke it, relying on the provider state being discarded on unmount. That reasoning covers leaving the page only. A task switch (`/tasks/A` to `/tasks/B`) keeps the same route element, so the provider and its pending launch survive and can type task A's command into task B's terminal for up to 30 s. No ADR or changelog line decides this. | Not deliberate: restore. Cancel on task change, reason `task-change`. |

## Acceptance Criteria
- [ ] AC-1-agent: In the Inbox, a row for a waiting AskUserQuestion offers "Dismiss" (row action menu, swipe, and the details); activating it calls `POST /api/external/inbox/<toolUseId>/dismiss`, the row leaves the list after the refresh (it hides the question in the Inbox only: Claude keeps waiting in the terminal, and on a live task the same question can come back as a terminal-prompt row, which has no Dismiss), and a text question, terminal prompt or phase gate row offers no Dismiss.
- [ ] AC-2-agent: The Mission artifact panel's "Pull request" row and the run-result delivery row show a status pill (Open, Merged, Closed, Draft) from `GET /api/external/pr-status`; when the state is `unknown` or the request fails no pill is shown and the link still opens.
- [ ] AC-3-agent: With a pending automatic launch for task A, switching straight to task B clears the pending launch (reason `task-change`) and a launch dispatched for B after the switch is kept; leaving the page, the second-tab case and the 30 s timeout still cancel.
- [ ] AC-4: spec.md FR-01.04 (pull request criterion) and FR-01.10 (auto-launch cancel criterion) carry the reworded Given/When/Then text; FR-01.04 dismiss criterion unchanged.
- [ ] AC-5: each restored behaviour has a test that fails without the fix; phone (393 px) and desktop (1440 px) screenshots of the dismiss action and the PR pill exist, and no visual baseline shifts without explanation.

**Pre-build AC record (Step 2a):** frozen in `.shipwright/planning/iterate/iterate-2026-12-17-lost-controls/ac-record.jsonl`: restore of FR-01.04.AC01; change of FR-01.04.AC08 and FR-01.10.AC04 (auto mode, unconfirmed, listed in the PR body).

## Spec Impact
- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.04 (PR criterion: surface moves from the retired transcript card to the Mission link; dismiss criterion restored unchanged), FR-01.10 (pending launch also cancels on task change)
- **REMOVE:** none

## Out of Scope
- A dismiss for text questions, terminal prompts, phase gates, codex and assistant rows (no server route; spec says text questions auto-clear).
- Any change to the Leadwright Inbox code merged in #769 beyond the minimal hunks needed (the Inbox row and details get an optional action; no change to `InboxPage.tsx`, `AssistantItems`, `components/org/*`).
- Un-retiring the Transcript sub-tab or mounting `BubbleTranscript`.
- A server change to the dismiss or pr-status routes.
- The Leadwright repository.

## Design Notes
Inbox: the row's `...` menu and swipe-left already list non-primary actions; Dismiss joins them as the last action with `danger: true` (red in the menu, same flag the board's Delete uses), so the hover zone, row height and the primary "Answer in the terminal" stay as decided by the mobile-app unit 5. The details foot gets a secondary `ax-btn2` "Dismiss" next to "Open task" (the lead panel's Dismiss is also a quiet secondary). No new primary button (DO-NOT 26). Mission: the pill reuses `.mc-pill` with the same `data-status` colours the delivery pill uses (merged = ok, open = warn, closed = err, draft = neutral); no new colour, no card container, no scroll container touched (DO-NOT 24, 27).

## Affected Boundaries
n/a - no serialized format changes; the dismiss and pr-status HTTP contracts are consumed as they are.

## Verification (medium+)
- Surface: web. Runner: Playwright via the repo's `isolated-stack.mjs` harness. Spec: `client/e2e/flows/127-lost-controls.spec.ts` (dismiss end to end on a seeded task plus phone and desktop screenshots; PR pill with the status route fulfilled in the browser; launch cancel is unit-level because the terminal injection needs a real pty).

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Launch-cancel design is StrictMode- and transition-safe; the weak spot is the ask_tool Dismiss (terminal-prompt resurfacing, prototype conflict); pill has no URL-leak path but the artifact anchor needs an https guard.
- **Findings:**
  - completeness/medium: a dismissed ask_tool row can return as a terminal_prompt row on a live task - disclose + AC-1 wording; server-side suppression declined (no server change in scope).
  - architecture/medium: Dismiss goes against the signed-off prototype - kept as the named judgement call; explicit yes/no for Sven in the PR body and report; fence stays green (REST, no pty write).
  - architecture/low: Dismiss could become the leading swipe action when `task` is undefined - fixed (`leading` excludes dismiss). Undo/confirm - disclosed (same as the lead-question Dismiss, no un-dismiss route).
  - architecture/low: render-time scope reset confirmed correct; test names the effect-based failure mode - no change.
  - completeness/low: reader-cancel timer and late `consumed` could leak across a switch - fixed (timer cleared on taskId change; consume only for the live token) with a test.
  - security/low: artifact anchor lacked a scheme guard; pill state must be a fixed table - fixed (https guard, fixed Record, github-pull shape mirror gates the status request).
  - architecture/low: live Merged beside recorded merged duplicates - superseded by the external review: the live pill is always shown (it is the live state, the host's pill is the recorded one); distinct aria-label and testid; open=warn colour recorded as a design decision.
- **Known limitations:** dismissed question may resurface as a terminal-prompt row on a live task; Dismiss has no undo.
- **Status:** 4 fixed, 3 disclosed, 1 declined (server suppression)

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Option A justified for launch-cancel and pr-pill; for inbox-dismiss A is a defensible judgement call with B (reword) as the smaller credible alternative. SHIPWRIGHT_VERDICT: approve
- **Findings:**
  - smallest-option/medium: frame per item; name B for inbox-dismiss as the alternative in the PR so the operator can flip it - accepted (PR body + report).
  - completeness/medium: say what Dismiss does to the waiting task - fixed (AC-1 and hook comment: hides the row only; the task still waits).
  - completeness/low: A to B to A must stay cancelled - fixed (test added).
  - security/low, complexity-cost/low: none to act on.
- **Known limitations:** none beyond the plan review's.
- **Status:** 3 fixed, 0 disclosed, 0 declined

## External Plan Review (glm + openai, driver claude)
- **Verdicts:** glm: findings (no verdict line), openai: revise
- **Findings:**
  - glm/medium: launch kept when dispatched in the switching commit - already tested ("does not cancel a launch the new task's own effect dispatches"); no change.
  - glm/medium: `undefined` scope becoming the first id must not cancel - fixed (guard + test).
  - glm/low: several `usePrStatus` calls per URL - declined: React Query dedupes on the shared key `["pr-status", url]` (one request per URL per 60 s).
  - glm/low: stale-assertion edit and new behaviour must land together - they do (one commit).
  - glm/low: differing recorded/live states - accepted: live pill always shown, covered by a test.
  - openai/medium: AC-2 vs hiding a matching Merged - fixed: the live pill is always shown (the plan review's hide rule is dropped).
  - openai/medium: verify A's launch cannot write after the switch - covered by design (the injection effect depends on the coordinator value, so its cleanup cancels the loop when the pending launch clears; token check in consume); no new code.
  - openai/medium: failed dismiss POST - fixed: the details stay open, show an inline error, the row stays; one POST per click (pending guard); tests added.
  - openai/low: drop `useAskDismiss` for an unconditional existing hook - declined: ~12 existing Inbox tests mock the hooks module without that export, so an unconditional call would break them and the wrapper also holds the kind check.
- **Status:** 4 fixed, 0 disclosed, 3 declined (with reasons)

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-17-lost-controls/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** glm/low: if the restored Dismiss is later judged wrong, remove FR-01.04's dismiss clause and retire the unused dismiss route together - accepted-and-noted (report).
- **Reconciliation:** the brief listed reword (B) without reasons; both reviewers took A. No plan rejection rationale conflicts.

## Confidence Calibration
- **Boundaries touched:** client to server dismiss route (`POST /api/external/inbox/:toolUseId/dismiss`, ask_tool only); client to `GET /api/external/pr-status` (gh-backed, 60 s TTL, shared React Query key); React Router task switch vs the launch coordinator provider; the Inbox fence (no pty write, textarea or clipboard in the Inbox tree).
- **Empirical probes run:** the launch-cancel and dismiss tests were run red without the fix (6 failures under `git stash`), green with it. Real Chromium via `isolated-stack.mjs`: dismiss through the row menu (tablet), the phone actions sheet and the details dialog (POST seen, row gone, a text question offers none); the PR pill in the artifact panel and in the run-result delivery row on desktop and phone with the pr-status route fulfilled. Finding: the pill first squeezed the delivery statement text to ~89 px; fixed by stacking number and pill, asserted by the spec (width cost under 30 px).
- **Test Completeness Ledger:** see the F5c entry (`test_completeness`): dismiss per kind, dismiss failure feedback, swipe/menu placement, PR pill states, unknown/error/non-GitHub URL, https anchor guard, launch cancel on task change, A to B to A, undefined to first id, 30 s timeout, late consume. Untestable: none. Untested-testable: 0.
- **Confidence-pattern check:** depth: every restored behaviour has a test that fails without the fix. Breadth: all three items, both form factors for the visible two. Known limit, disclosed: a dismissed ask_tool can reappear as a terminal_prompt row while the task is live (Claude keeps waiting); the live pill needs the GitHub CLI.

## Review Dispositions (cascade at pin 9c134849)
- spec-reviewer: PASS, all three ACs match.
- code-reviewer (round 1 REJECT at f924f42, fixed): blocking in-flight POST /launch window (dispatch now bound to its scope, `DROPPED_LAUNCH`), stale pill after a failed refetch, double activation of Dismiss, `pull/0` in the URL mirror, test strength. Round 2 and the final round: PASS with low items only.
- code-reviewer low items NOT done (reasoned): row-level message for a failed Dismiss from the row menu or swipe (the row visibly stays, the details show the error, the route is idempotent); `pendingTokenRef` stays a render-mirrored ref (a failure mode only drops a launch, never mis-targets one); reader-cancel timer dependency has no dedicated test (the only observable effect is the cancel path the coordinator tests cover); two forms of the https anchor check; `LaunchFailureRecovery` and `DesignGateDecision` ignore the dropped token (the coordinator drops it for them as well); `dismissInboxItem` does not `encodeURIComponent` the tool-use id (pre-existing, id is server-generated); Dismiss in the details is inside the `task &&` foot while the row action is not gated (orphan rows); `failed` persists until the next attempt; `lastCancelReason` carries `task-change` for a dropped late dispatch (no consumer).
- doubt-reviewer: round 1 medium (failed Dismiss 404 left no refresh) fixed (invalidate on settle); dropped-launch flash and prewarm fixed for the Launch and Resume CTAs. Final round, two lows rebutted: (1) a dropped launch leaves task A in `awaiting_external_start` with no Launch/Resume button until the server reaches a recovery state: the same orphan already exists for leaving the page (ADR-068-A1), and the old outcome was A's command typed into B's terminal; (2) the surviving header on B can show "Preparing..." until A's request settles: pre-existing, nothing is mis-targeted.
- external review (glm + openai, code mode, run before the fix rounds): openai `revise`, glm `revise`; fixed: in-flight dispatch, stale pill on a failed refetch, test strength, miniplan deviation note. Declined: Dismiss in the wide-row hover zone (the 2J decision keeps ONE primary button there; Dismiss stays in the row menu on narrow rows, the phone sheet and the details).
- visual-reviewer (opus, two rounds on real Chromium captures): round 1 reject (phone delivery row squeezed the statement to one glyph, stale file), fixed by wrapping the row; round 2 approve. No `iterate_visual.py` capture receipt: the capture tool needs zero console errors and every page of this machine logs 404s from `/api/org/*` (Leadwright not set up), so the receipt could not be produced (reported in the PR).
