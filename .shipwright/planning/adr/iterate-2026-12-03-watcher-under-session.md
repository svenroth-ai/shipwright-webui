# A watcher's proposed answer under the Inbox session row it answers

Run: `iterate-2026-12-03-watcher-under-session` · change (MODIFY FR-01.71) · complexity medium · rework of
assistant-sessions WU 12 (PR #671, 9562460c) after the operator's design call of 2026-12-03.

## Context

WU 12 listed a watcher's proposed answer (Leadwright item kind `watcher_answer`) in the Inbox's "Your assistants" group and
kept an answered one listed without buttons ("Already answered in the terminal, nothing sent"). Both were recorded design
decisions against the approved mockup (`01-inbox.html`, frame `01-inbox.inbox.desktop.html`, the `ax-pair` row), left to the
operator. The operator decided to follow the mockup.

## Decision

- **Placement (client only, `client/src/pages/inbox/watcherPlacement.ts`).** A proposal whose question the server read as
  open is shown right under the ONE awaiting row of the watched session, inside that session's project group, as an indented
  row with a hook icon (`.ax-pair`, `.ax-pair-hook`, mockup values: 28 px indent, 14 px on a phone). The watched session is
  the task's current session (`ExternalTask.sessionUuid`, the one the server's question check reads); for a task not on the
  board, the task's only session group in the Inbox. The row and its title button name the session row's question title
  (`inbox-q-<key>`, on the row's `h3`) in `aria-describedby`; the pair has no question line of its own and its sentence says
  "the question above" (per situation: sends, stuck, notice).
- **No guessing.** No awaiting row, several awaiting rows, an `unknown` question (unreadable transcript, or a session past the
  server's per-request read budget), or a task list still loading: the proposal is a plain row of its own (with its question
  line naming the session, its `aria-describedby` target) at the end of the task's project group, or Unassigned when the task
  is unknown. It keeps Approve, Decline and Discuss; Discuss opens the item's task terminal as before.
- **Answered = not listed.** A proposal with `question === "gone"` (answered in the terminal, the turn moved, the session is
  done) is not listed or counted in the Inbox. One the assistant sent after Approve is no longer an open Leadwright item.
- **Never twice.** Watcher items are taken out of the "Your assistants" group; every other assistant item stays there.
- **Counts and filters.** Listed proposals count under Open and Awaiting reply and the header total; under Notices, Reminders
  and Parked they are hidden. Placement runs after filtering, so a filter that hides the question row shows the proposal plain.
- **Polling skew.** The Inbox reads every 3 s, the items every 30 s. A question row is identified by session, row key AND
  question text (some row keys name only the task, so the next question keeps the key). When a proposal's question row leaves
  or another question takes its place, the page reads the items again at once and holds the proposal plain until a read that
  landed after the hold (a cancelled or failed re-read keeps it held), so an answered proposal leaves instead of lingering and
  is never shown as the answer to the next question. A menu question the server read must match an `ask_tool` row's question
  to pair. Placement and counts wait for the task list. The detail sheet is held by the page (by item id), so a proposal that
  moves keeps its sheet open. Row ids are session-scoped (`inbox-q-<session>-<key>`), unique in the page.
- **Unchanged.** Actions (Approve, Decline with reason, Discuss), the stage and notice notes, and the design call that there
  is no editable answer field (Leadwright keeps the answer out of the state file and offers no command to read or change it).
  The assistant page's "Waiting for you" still lists an answered proposal without buttons (out of scope: the request is the Inbox).

## Mockup deviations (updated)

- Removed: placement in "Your assistants"; answered item kept listed. The WU 12 mini-plan carries a superseded note.
- Kept: no editable answer field; the chip reads "watcher proposes" / "not sent" (WU 12 wording) rather than the mockup's
  "assistant proposes".
- New: a proposal whose question row is not in the Inbox is a plain row in its project group (the mockup has no such state).

## Rejected alternatives

- A new `InboxItem` kind for watcher proposals flowing through `InboxCard`: widens the server's `/api/external/inbox` contract
  (exhaustive kind switches, schema-sync tests) for a client-only placement; the row, sheet and actions already exist.
- Pairing with the task's last session group, or after any row of the session: both guess (a task can have an old and a new
  session; a session can show a notice that is no question). Reviewers (internal plan, GLM, GPT) flagged it; rejected.

## Reviews

- Internal plan review (opus): 9 fixed, 2 disclosed. Internal architecture review (opus): build as proposed, 1 fixed, 1 disclosed.
- External plan review: openai revise, glm findings; all fixed (pairing key, anchor, unknown, races, counts). Architecture
  review: glm approve, openai approve, as proposed.
- Spec review (opus): PASS. Code review (opus): 1 medium (duplicate render and id across two sessions of one task: fixed by
  session-scoped matching and ids, tested), 3 low (counts while tasks load, effect cost and re-read cascade, re-read test
  outcome: all fixed). External code review: openai revise (re-pair under a new question: fixed; e2e control item and
  Unassigned case: added), glm approve (null project id: declined, `ExternalTask.projectId` is a non-null string and the
  rule matches `useInboxData`; filter bar over an empty body: declined, unreachable because the filter falls back to Open when
  its count is 0).
- Doubt review (opus): 1 medium (a new question under a task-named row key not detected: fixed by question identity, test
  mutation-checked), 2 low (hold released by a cancelled or failed read: fixed by releasing on a later landed read, tested; a
  first observation with no earlier anchor: menu questions now must match, the rest accepted, display only).

## Carried over

- Leadwright never closes a `watcher_answer` item whose turn moved: the Inbox now hides it, so it stays open in Leadwright and
  only the assistant page lists it (a Leadwright follow-up: close an item whose turn moved). Already on the WU 12 close-out list.
- An open Decline popover of a proposal that moves between pair and plain (its question row leaves while the operator types a
  reason) is remounted and loses the typed reason; the items re-read makes such a move rare and short.
- A first look at the Inbox whose question rows are newer than the server's question check has no earlier pairing to compare
  with; for a non-menu question (a terminal prompt, free text) the proposal can show under the newer question until the next
  items poll (30 s). Display only: Leadwright's watcher re-checks the turn before sending (`stillMayAnswer`, and the WU 11 route
  refuses a moved turn), so nothing wrong is sent. Closing it needs the matched turn ref in the item view (a server change).
