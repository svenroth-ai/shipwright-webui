# Iterate: a watcher's proposed answer under the session row it answers

- **Run ID:** iterate-2026-12-03-watcher-under-session
- **Type:** change (MODIFY)
- **Complexity:** medium
- **Status:** implemented
- **Reference:** rework of assistant-sessions WU 12 (PR #671, 9562460c); operator design call 2026-12-03 on the two design
  decisions WU 12 recorded against mockup `01-inbox.html` (placement, answered item left listed).

## Problem

WU 12 lists a watcher's proposed answer (Leadwright item kind `watcher_answer`) in the Inbox's "Your assistants" group,
apart from the session whose question it answers, and keeps an answered item listed without buttons ("Already answered in
the terminal, nothing sent"). The approved mockup (`01-inbox.html`, frame `01-inbox.inbox.desktop.html`, the `ax-pair`
row) puts the proposal directly under the session row it answers, inside that project's group, and removes both once the
question is answered. The operator decided to follow the mockup.

## Goal

1. A `watcher_answer` item whose question the server read as open (`watcher.question === "open"`) is shown directly
   under the ONE awaiting row of the watched session (the task's current `sessionUuid`, the session the server's question
   check reads; for a task not on the board, the task's only session group in the Inbox), inside that session's project
   group, as an indented pair row with a hook icon; its `aria-describedby` (row and title button) points at that row's
   question title. With no awaiting row, several, or `question === "unknown"`, the item is shown plain (goal 3). It is
   never shown in the "Your assistants" group. Several proposals keep their age order.
2. An item whose question is answered (`watcher.question === "gone"`: answered in the terminal, the turn moved, or the
   session is done) is not listed in the Inbox at all and not counted. An item the assistant answered after Approve is
   already gone from Leadwright's open items (nothing to do).
3. An unanswered item whose session has no Inbox row (the session is not waiting on a question the Inbox shows, or the
   task is not on the board) is a plain row of its own in the session's project group (Unassigned when the task is
   unknown), naming the session through its question line, which is its `aria-describedby` target.
4. Actions unchanged: Approve, Decline (with reason), Discuss (navigates to the session's terminal). No editable answer
   field (Leadwright offers none; WU 12's design call stands).

## Acceptance Criteria (frozen in `ac-record.jsonl`)

- AC1 (change FR-01.71.AC65): Given an assistant that watches a session proposes an answer to a question that session is
  still asking, when the operator opens the Inbox, then the proposal reads Proposed with that answer directly under that
  session's row in its project's group, is tied to that row for screen readers, is not listed a second time under Your
  assistants, and offers Approve, Decline and Discuss; pressing Approve only tells Leadwright, and nothing is typed into
  the session from the Inbox.
  - Assertion: InboxPage with an `ask_tool` inbox item for task `task-7` and a watcher item with `sessionTaskId: task-7`:
    the element after `inbox-card-<key>` in the group's list is `inbox-assistant-item-item-w` with `data-placement="pair"`,
    its `aria-describedby` is the session row's `id`, `inbox-assistant-items-group` does not exist, the three action
    testids exist; Approve calls only the approve route (unit + e2e).
- AC2 (change FR-01.71.AC66): Given the question an assistant proposed an answer to was answered, by the operator in the
  terminal or by the assistant after Approve, when the operator opens the Inbox, then the proposal is no longer listed
  anywhere in the Inbox and is not counted as open.
  - Assertion: a watcher item with `question: "gone"` renders no `inbox-assistant-item-item-w` and the header count does
    not include it (unit + e2e).
- AC3 (add FR-01.71): Given an assistant proposes an answer to a question that is still open but the session has no row in
  the Inbox, when the operator opens the Inbox, then the proposal is listed as a row of its own in that session's project
  group, naming the session it answers, with Approve, Decline and Discuss.
  - Assertion: no inbox item for `task-7`, task `task-7` in project `proj-a`: `inbox-project-group-proj-a` contains
    `inbox-assistant-item-item-w` with `data-placement="plain"`, its `aria-describedby` targets its question line naming
    the session; unknown task -> the Unassigned group (unit + e2e).

## Spec Impact
- **Classification:** modify
- **ADD:** none (the new AC is folded into FR-01.71)
- **MODIFY:** FR-01.71 — two AC reworded (placement, answered item removed), one AC added (orphan proposal); the FR row's
  description gains one sentence.
- **REMOVE:** none

## Out of Scope
- The assistant page's "Waiting for you" list (it keeps showing an answered item without buttons; the request is about the
  Inbox).
- Any server or Leadwright contract change; the editable answer field; the WU 12 close-out list items not named here.
- Counting watcher items in the filter chips differently from other assistant items beyond what the placement needs.

## Design Notes
- Mockup: `origin/docs/lead-sessions-mockups:.shipwright/planning/campaigns/lead-sessions-mockups/01-inbox.html` and
  `frames/01-inbox.inbox.desktop.html`: `.ax-pair { margin-left: 28px }` (14px on a phone), `.ax-pair-hook` (lucide
  corner-down-right, white 70 %), chip "assistant proposes" (kept: "watcher proposes"), sentence "its answer to the
  question above, sent once you approve".
- Deviations kept: no editable answer field (Leadwright contract); the chip reads "watcher proposes"/"not sent" as WU 12.
- Deviations removed: placement in "Your assistants"; answered item kept listed.
- Filter chips: watcher items count under Open and Awaiting reply (they answer an awaiting question); under Notices,
  Reminders and Parked they are hidden. Placement runs after filtering, so a pair whose row a filter hides is plain.
- Polling: the Inbox reads every 3 s, the items every 30 s. When a proposal loses its paired row, the page reads the items
  again at once so an answered proposal leaves instead of waiting as a plain row; the detail sheet is held at page level
  (by item id) so a move between pair and plain keeps it open. Watchers are placed only once the task list is loaded.

## Affected Boundaries
n/a: client-only rendering of the existing `/api/org/assistant-items` and `/api/external/inbox` reads; no serialized
format changes.

## Verification (medium+)
- Surface: web. Runner: Playwright e2e `client/e2e/flows/assistant-watcher-items.spec.ts` via the isolated stack
  (F0 through `scripts/f0.py` in WSL) plus Vitest unit tests.

## Confidence Calibration
- **Boundaries touched:** none (client-side composition of `/api/org/assistant-items` and `/api/external/inbox`).
- **Empirical probes run:** mutation probes - disabling the items re-read made the "row leaves" test fail; disabling the
  hold-plain made the "another question replaces it" test fail; real Chromium (isolated stack) placed the pair 10+ px
  indented right under its question row at 375 px with `aria-describedby` resolving to the question text; a two-session
  task with two `terminal_prompt` rows shows the proposal once with a unique describedby target.
- **Test Completeness Ledger:** see the F5 block (`iterate_latest.test_completeness`): every behavior tested, 0 untested.
- **Confidence-pattern check:** depth - pairing key, anchor kind, ambiguity, unknown, polling skew, ids; breadth - pair,
  plain, Unassigned, gone, filters, counts, loading, empty state, sheet; no cross-component framework machinery touched.

## Internal Plan Review (opus-plan-reviewer)
- **Ran:** yes
- **Severity:** medium
- **Summary:** Mockup-faithful and keeps the server's inbox contract; fix the pairing key, the anchor row kind, unknown/notice handling, polling skew, the AC1 test shape, the aria target and the count/empty-state gates before building.
- **Findings:** architecture/medium pair on task.sessionUuid - fixed; completeness/medium pair only with an awaiting row - fixed (only one awaiting row, else plain); completeness/medium `unknown` question - fixed (plain, buttons stay); completeness/medium pair wording per situation - fixed (`itemSentence({ above })` per situation); architecture/medium 3 s vs 30 s polling and remount state - fixed (items re-read when a pair loses its row, page-level sheet, place after tasks load), disclosed (an open Decline popover still remounts on a move); completeness/medium AC1 sibling assertion - fixed (list order + compareDocumentPosition); architecture/medium aria target - fixed (id on the session row's h3, describedby on row and title button, hook aria-hidden); completeness/medium counts/empty state/parked - fixed; architecture/low project resolution and immutability - fixed (same rule as useInboxData, copies, tested); completeness/low hidden items stay open in Leadwright - disclosed (carried over).
- **Known limitations:** an open Decline popover of a proposal that moves between pair and plain loses its typed reason; answered proposals stay open in Leadwright (only the assistant page lists them).
- **Status:** 9 fixed, 2 disclosed, 0 declined

## Internal Architecture Review (architecture-internal-reviewer)
- **Ran:** yes
- **Severity:** low
- **Summary:** Build as proposed; client-only, nothing new to keep; pin the pairing rule when one task has several rows or several proposals.
- **Findings:** necessity/low - accepted; completeness/low brief lists no options - noted; completeness/medium pairing rule - fixed (current session + only awaiting row, age order); completeness/low stale `open` after an answer - disclosed (Leadwright's watcher re-checks the turn before sending: `stillMayAnswer` / the WU 11 route refuse a moved turn); security/low - none.
- **Known limitations:** see Internal Plan Review.
- **Status:** 1 fixed, 1 disclosed, 0 declined

## Architecture Review
- **Brief:** `.shipwright/planning/iterate/iterate-2026-12-03-watcher-under-session/architecture_brief.md`
- **Verdicts:** glm=approve · openai=approve
- **Smallest thing that would do (per reviewers):** as proposed
- **Findings:** none
- **Reconciliation:** the mini-plan's rejected alternative (a new inbox item kind) was not raised; nothing to reconcile.

## External Plan Review
- **Verdicts:** openai=revise · glm=(findings, no verdict line)
- **Findings:** pairing on the task's last session (high/medium, both) - fixed (current session uuid, only awaiting row, ambiguous -> plain); multi-row anchor vs describedby (medium) - fixed (anchor = the one awaiting row, the pair renders right after it); unknown-task session name and Discuss (medium) - covered (question line uses the server's session title; Discuss uses the item's task id) and tested; race between the two reads (medium) - fixed + tested (plain until the re-read); chip counts and absent group (low) - tested; filter hides the row (low) - by construction (placement after filtering), tested under Awaiting reply.
