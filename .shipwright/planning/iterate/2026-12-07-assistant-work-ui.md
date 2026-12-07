# Iterate Spec: assistant work sessions in the UI

- **Run ID:** iterate-2026-12-07-assistant-work-ui
- **Type:** bug (two defects) with three small behaviour additions
- **Complexity:** medium (server and client, security-relevant session control, FR-01.82)
- **Status:** built
- **Brief:** `Spec/prototype-app/briefs/assistant-work-ui.md` (follow-up to PR #694, server only)

## Goal
A work session that an assistant started is visible and controllable in the UI: Done ends it,
nothing types a launch command into it, a prompt it waits on is shown, and its proposal reads as
what it does.

## Findings from reproduction (code read at origin/main 15cc1c571)
1. Done: `/close` ends the terminal of an `assistantWork` card (`external/tasks/lifecycle.ts`);
   drag and "Move to..." call `/column`, which only moves the card. Defect confirmed.
2. Launch / Resume: the server ALREADY refuses (`assistant-work/wiring.ts` `launchRefusal`, 409
   `assistant_work_session_running`, also for fork). No click can reach the running session. The
   defect is client-only: card, list and detail page still offer the buttons and show an error.
3. Waiting: the liveness route answers only for assistant tasks. Confirmed.
4./5. All proposals read "Create task"; a work proposal prints its text twice in the row and the
   assistant page (cut copy) and twice in the sheet (full `reason` plus `messageText`).

## Acceptance Criteria
- [ ] AC1 Moving a work card whose session runs to Done (drag, "Move to...", "Close (mark done)" on
      card, list or detail page) opens a confirmation. Confirm calls `POST /tasks/:id/close` and
      never `/column`; Cancel sends no request.
- [ ] AC2 A work card with no running session and no open terminal goes to Done through `/close` without asking (with a terminal open it asks, as AC1); every
      other card keeps today's calls (`/column` for a move, `/close` for Close) without asking.
- [ ] AC3 Task responses carry `assistantWorkSession: "running" | "waiting_for_you"` only for a
      not-done `assistantWork` card whose terminal in this server runs Claude Code; never persisted.
      While it is set, card, list row and detail header offer "Open terminal" and no control that
      calls `/launch` (header CTA, failure recovery, "Answer" in the transcript feed). When the
      process has ended (also when a plain shell is open since) Resume is offered as before.
- [ ] AC4 A work session on a CLI permission or trust prompt (`screenWaitsForYou`) shows "Waiting for
      you" on its card and one Inbox row that opens its terminal; no second row for the same task
      when the Inbox already lists a question for it.
- [ ] AC5 A work proposal is flagged by the items list (`work: "startable" | "mismatch"`): button
      "Start session", text says approving can start a session, the command text appears exactly once
      in row, sheet and assistant page; on `mismatch` Approve is disabled with a reason. An ordinary
      task proposal keeps "Create task".

## Spec Impact
- **Classification:** modify
- **ADD:** none
- **MODIFY:** FR-01.82 (UI behaviour of the work cards and proposals)
- **REMOVE:** none

## Out of Scope
- The editor for the projects an assistant may work in (separate iterate).
- Restyling (parallel `mobile-app` campaign): behaviour and labels only.
- `/column` stays decoupled from session state (DO-NOT #23).
- A session running in ANOTHER WebUI server on the same machine (this server has no terminal for it;
  nothing can type into it from here).

## Design Notes
Existing parts only: confirm dialog in the look of `ConfirmDeleteDialog`, the assistant chip look for
"Waiting for you", `buildTaskTerminalDeepLink` for "Open terminal".

## Affected Boundaries
| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| `external/_shared/helpers.ts withLiveSession` | client `ExternalTask.assistantWorkSession` | JSON (response only) |
| `routes/org-assistant-items.ts` | client `AssistantItemView.work` | JSON |
| inbox `assistant_session` notice `noticeKind: "waiting"` | `inboxRowModel.ts` | JSON |

## Confidence Calibration
- **Boundaries touched:** the three rows above
- **Empirical probes run:** real browser on the isolated stack: drag and menu Close open the dialog and Cancel sends no POST; confirm calls `/close` (task `done` on the server); Enter on "Open terminal" opens the terminal; the header button switches to the terminal twice in a row; the real items route renders a startable and a mismatching proposal. Not probed: a real Claude Code process (no test may start one); its session fields are injected in the browser and derived in server tests.
- **Test Completeness Ledger:**

| Behaviour | Status | Evidence |
|---|---|---|
| Done by drag asks, cancel sends nothing, confirm calls close | tested | `workSession.ui.test.tsx`, `e2e/flows/assistant-work-ui.spec.ts` |
| Done from card menu (move, close) asks | tested | `workSession.ui.test.tsx` |
| Ordinary card to Done unchanged | tested | `workSession.ui.test.tsx` |
| Ended work card to Done uses close without asking | tested | `workSession.ui.test.tsx` |
| No Launch or Resume while running (card, list, header, Answer) | tested | `workSession.ui.test.tsx` |
| Session state derivation (running, waiting, starting, ended, plain shell) | tested | `session-view.test.ts` |
| Waiting chip and one Inbox row | tested | `workSession.ui.test.tsx`, `session-view.test.ts`, `inboxRowModel.assistant-session.test.ts` |
| Proposal label, text once, mismatch not approvable | tested | `workProposal.test.tsx`, `org-work-proposal.test.ts`, E2E |
| Terminal link works repeatedly on the task page | tested | E2E |

- **Confidence-pattern check:** the two defects found after the first green run (one-shot deep link, Enter on the button) came from reading the consumers, not from tests; both now have a browser assertion.

## Verification (medium+)
- **Surface:** web
- **Runner command:** Playwright spec `client/e2e/flows/assistant-work-ui.spec.ts` on the isolated stack
- **Evidence path:** `.shipwright/runs/iterate-2026-12-07-assistant-work-ui/`

## Amendments after plan review
- AC3: `running` also covers a start that is under way (no `spawnedAt`, younger than the foreign-start window), so no CTA the server refuses is offered.
- AC4: the waiting row is dropped when the Inbox route already lists ANY entry for the task (dedup after all appenders); it carries `resumable: false`.
- AC5: a proposal whose stored request cannot be read is `mismatch` (fail closed) and the disabled Approve says it could not be checked.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Fits the defects; dedup place and one shared predicate needed.
- **Findings:** Inbox dedup (medium, fix: in the inbox route) · separate waiting branch, resumable false (medium, fix) · predicate shared with launchRefusal, optional peek on the helper (medium, fix) · pending start window (medium, fix) · confirm from stale poll (low, decline: an existing card never gets a new work session, and a starting one already carries the field) · unreadable request is mismatch (low, fix) · peek cost and try/catch (low, fix) · E2E stubs (low, fix: real /close in the flow, server tests named in the ledger)
- **Known limitations:** none
- **Status:** 7 fixed, 1 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Option A is the smallest that solves it; derive the field with the launch refusal's predicate.
- **Findings:** pending start (medium, fix) · peek cost (low, fix) · mismatch enforced server-side (low, already so: the start route re-checks digest and approval) · one client helper for Done (low, fix) · screen-text spoofing is cosmetic (low, accepted)
- **Known limitations:** "Waiting for you" is read from screen text; model output imitating a prompt could show it. Nothing is typed from it.
- **Status:** 3 fixed, 2 disclosed

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-07-assistant-work-ui/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** field correctness tied to the shared prompt detection (low, accepted: one function, tested)
- **Reconciliation:** the plan had rejected a client-only derivation; reviewers agree.

## External Plan Review
- openai=revise: confirmation race (high, fixed by the pending-start amendment; an existing card never starts a second work session) · live updates (medium: board, detail and Inbox already poll) · approval revalidation (medium: already server-side) · E2E through real routes (medium, partly: real /close, session field injected because a real Claude Code process cannot run in the test)
- glm=approve (verdict line misspelled): peek cost, discriminator (the pty's program, `isClaudeProgram`), close rollback (existing mutation rollback), dedup key.

## External Code Review
- openai=revise, glm=approve. Dispositions:
- accepted-and-fixed: the design-gate bar disabled Cancel too while a work session ran (medium); it now shows "Open terminal" instead, which also answers glm's dead-end note.
- accepted-and-fixed: Close from the list and detail menus had no test (low).
- rejected: a stored reason quoting the command twice (medium); the page shows the stored text once and unaltered, because the operator must read what Leadwright stored.
- rejected: a drop for a task that left the list sends nothing (low); a vanished task has nothing to move.
- rejected: `/close` also sets the board column (DO-NOT #23; asserted by the browser test).

## Doubt Review dispositions
1. high, fixed: a session the operator resumed after the work session ended would have been ended without asking; the card now asks whenever a terminal is open.
2. medium, fixed: a failing write in `/close` left the session running behind a Done card; the terminal is ended all the same.
3. medium, declined: `/column` does not refuse Done. The brief decides the routing on the client and keeps `/column` apart from session state (DO-NOT #23). Residual: a browser tab still running the previous version must be reloaded.
4. low, declined: the approve route does not repeat the text check. The start route refuses anything but the approved command; the text check decides what is shown.
5. low, declined: only a work proposal carries `answerSha256` among task proposals (Leadwright CLI contract, `task create --work`).
6. low, declined: `refreshRowFromDisk` merges and keeps an unwritten local change (`core/sdk-sessions-refresh.ts`), so a Done during a start is not overwritten.
