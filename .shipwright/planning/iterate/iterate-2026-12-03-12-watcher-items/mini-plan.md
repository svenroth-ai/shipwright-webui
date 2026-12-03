# Mini-plan: WU 12, a watcher's proposed answer in the Inbox, and the "Watched by" control (AS-6, AS-19)

Run: iterate-2026-12-03-12-watcher-items. Campaign assistant-sessions, WebUI unit 12, the last WebUI unit (complexity
medium). Spec: the campaign sub-iterate file `sub-iterates/12-watcher-items.md` plus the brief (3a, 4 AS-6 and AS-19, 4a, 5a-5c, 9b).

## Goal
- A `watcher_answer` item shows in the Inbox with "Proposed: <answer>", tied to the question it answers, with the three
  shared actions (Approve, Decline, Discuss). Approve goes to Leadwright's `item approve` (WU 6 route) only; the watcher's next
  tick sends through the WU 11 answer route. Nothing is ever written into a session from the Inbox.
- A question already answered in the terminal reads "Already answered in the terminal, nothing sent", with no buttons.
- The task page has a "Watched by" control (operator only): `watch set` / `watch clear` through the CLI with the secret, and the
  task shows its watcher. It renders nothing without leadwright.json.
- The stage-semantics decision of the orchestrator (binding, 2026-12-03): the WU 11 route's `assistant_not_acting` refusal
  STAYS (no route or contract change). The UX closes the gap: an item whose watcher is not in stage `acts` says up front that
  Approve does not send and the answer goes in the terminal; a notice item says Approve only closes it.
- The carried-over fixes the unit's flow depends on: the three WU 11 answer-route mediums (trailing backslash, chunked write
  failures, input-box check not anchored), the WU 7 3f-bis medium (message reads sharing one limiter key and deadline), the
  in-flight key released by the child's real end, `Origin: null` refused in `cliReadSiteGuard`, `messageUnreadable` failing
  closed, no refetch on window focus.

## Contract consumed (Leadwright origin/main d97a957, unit 12, PR #176; read with `git show origin/main:<path>`, never edited)
- Item: `{ kind: "watcher_answer", assistant, ref: <turnRef>, sessionTaskId: <watched task>, state, reason }`
  (`lib/watcher-answer.ts`, `schemas/leadwright-state.schema.json`). The kept answer text is NOT in the state file: only the
  preview in `reason` is shown.
- Reason forms (`daemon/watcher-send.ts`, `daemon/watcher-wakes.ts`): proposal `...; proposed answer: <preview>` (preview up
  to 600 characters); a failed send `not sent: <why>; proposed answer: <preview>`; notices `not sent, <why>; answer it in the
  terminal (approving this entry only closes it)[; the answer was: ...]` and `the watched session waits on <tool> ... a watcher
  never answers that: answer it in the terminal`. No structured notice flag exists (carried over to Leadwright).
- Commands: `item approve|decline <id>` decides it (closes it; on approve the watcher's next tick sends the kept answer,
  `daemon/watcher-approved.ts` `stillMayAnswer` refuses for a stage other than `acts` with `assistant_not_acting` and opens a
  notice); `watch set <taskId> --assistant <id>` -> `{ taskId, watch: { assistant, setBy, at }, changed }`; `watch clear <taskId>`
  -> `{ taskId, cleared: {...} }`. State: `watchedBy: { <taskId>: { assistant, setBy: "operator", at } }`.
- Leadwright never marks a watcher item `gone` when the operator answers in the terminal, so the WebUI reads "still open?"
  from the watched session's transcript by the answer route's own rule (`turnRef` = the last turn entry's uuid, or a pending
  question's tool_use id).

## Changes
1. Server, answer route (carried over): `answer-text.ts` strips trailing backslashes; `answer-screen.ts` `inputBoxEmpty` is
   anchored to the lowest bordered input box; `pty-write-chunker.ts` / `pty-manager.ts` take an `onDone` so the route learns
   that a chunked write failed; `answer-route.ts` waits for it (30 s cap), closes a bracketed paste on failure, audits
   `landed: false` and answers 503 `answer_write_failed`.
2. Server, reads and guards: `org-cli-read-gate.ts` (deadline in the limiter key; `Origin: null` refused), `org-messages.ts`,
   `leadwright-cli-client.ts` (the contract probe never carries `onClosed`), new `org-exclusive.ts` (in-flight key held until the
   child's `onClosed` or a 2 minute cap) used by `org-approvals.ts` and the watch route.
3. Server, new: `org-watcher-items.ts` (reason wording, question check from the transcript), `org-assistant-items.ts` attaches
   `watcher` to each open watcher item, `org-watch.ts` (GET and POST `/api/org/tasks/:taskId/watch`), types `org-watch.ts`, wiring.
4. Client: `assistantItemModel.ts` (watcher situation, words, fail-closed `messageUnreadable`), `WatcherItemLines.tsx`, the Inbox
   row and sheet, `AssistantItemActions.tsx` (no buttons for a gone question; the note describes Approve), `useAssistantItems.ts`
   (no refetch on focus), `watchApi.ts` and `WatchedByControl.tsx` mounted in `MissionTopRow.tsx`.
5. Tests: answer-route carry-over, chunker `onDone`, org-watch (GET, POST, guards, exclusive, the item projection), org-exclusive
   (fake timers), limiter key, model, Inbox watcher items, watch control, schema-sync for the two type files.

## Design decisions (differences from the approved mockup 01-inbox.html, recorded)

> **Superseded 2026-12-03 by `iterate-2026-12-03-watcher-under-session` (operator design call):** the first two
> decisions below no longer hold. The proposal now sits right under the session row it answers inside that project's
> group (a plain row there when the session has no row), never in "Your assistants", and an answered proposal is not
> listed in the Inbox at all. The editable answer field stays out (third decision unchanged).

- Design decision: an answered question stays listed as "Already answered in the terminal, nothing sent" with no buttons (the sub-iterate's acceptance criterion 2 and the brief), instead of the mockup's "both rows go". Leadwright never closes a watcher item when the operator answers in the terminal, so the WebUI cannot remove it; the closing fix is Leadwright's and is carried over.
- Design decision: the proposal is listed in the "Your assistants" group, not under the project session row (the orchestrator named this gap to carry over); its aria-describedby points to its own question line, which names the session. The move needs the operator's design call and is carried over.
- Design decision: the mockup's editable answer field in the sheet is not built: Leadwright's contract keeps the answer out of the state file and offers no command to read or change it, so the sheet shows the preview only. Carried over as a Leadwright contract request.
- The input box after a write that fails part-way: chunks already written stay in the box (only the paste is closed); the frozen criterion was reworded to promise only that the operator is told it did not land.

## Placement gap (carried over; closed by iterate-2026-12-03-watcher-under-session)
The mockup (`01-inbox.html`) places the watcher item under the project session row; here it is listed in the "Your assistants"
group like every other assistant item. Moving it is a layout change that needs the operator's design call.

## Not built here (carried forward in result.json)
See `carried_over`: the remaining WU 11, WU 7, WU 14C items; Leadwright-side: a structured notice flag, closing a watcher item
when the operator answers in the terminal; the vendored CLI contract is behind origin/main; operator: the 4A3 live proof.
