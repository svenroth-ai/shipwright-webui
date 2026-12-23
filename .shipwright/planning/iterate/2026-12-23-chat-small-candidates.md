# Chat and phone polish: interrupted turn notice, switch knob, header at 600 px, one stale browser test

- **Run:** iterate-2026-12-23-chat-small-candidates
- **Type:** change, medium (raised from small during the build, see below)
- **Spec impact:** ADD three criteria (FR-01.86: one; FR-01.38: two)

## What changes
1. **Interrupted turn.** When a chat is shown from its session file (no running Claude process) and its last turn was cut off (the last entry is a message of the user without any answer, or a step without a result), a muted line "This turn was interrupted" stands at the end of the conversation. It goes when a new turn starts. A turn the user stopped already reads "Request interrupted" and gets no second line.
2. **Switch knob on a phone.** The knob of a switch that is off sits inside the switch, at the left end and vertically centred. First reproduce at 390 px on the Remote Control row of a task's info panel and in Settings; if no switch is off place today, the unit adds the guarding test only and says so.
3. **Task header at 600 px.** Title and controls of the task page's header fit at 600 px; no sideways scroll, nothing cut off. First reproduce; same rule as point 2 if nothing is wrong.
4. **Stale browser test.** `client/e2e/flows/V9-mobile-a11y-guards.spec.ts` (about line 143) expects the painted Agents pill to be 44 px high. Since the tablet sizes change the pill is painted compact with a 44 px hit area (`client/src/styles/mission-sidebar.css`, `.env-row .env-pill-btn::after`). The test measures the hit area instead; its title stays.

## Raised to medium during the build

The unit was classified small. The interrupted-turn notice turned out to need a judgement about processes, not only about the session file, and the diff passed 1200 lines. It is therefore handled as medium: this spec, the full review cascade and an external code review.

## What was built (item 1)

- `server/src/chat/chat-history-cutoff.ts` decides from the session-file lines whether the last turn was cut off: a message without an answer, a step without a result, or a finished step without a reply. The latest assistant line decides: a turn Claude ended itself (stop reason end of turn) is not cut off, a continuation after it (woken by a task notification or a meta line) is judged again. A user stop, local command output and compaction notices are handled.
- "Without a running Claude process" is tested (`chat-session-holder.ts`): no line while this server's terminal for the task runs or stops, or while a registered live process other than the chat's own child holds the session. On a read of the conversation, no answer from the probe within one second counts as held. A later look has no such limit: it waits for the probe's answer, so that a registration whose lookup is always slow is still resolved.
- A cut-off that is not said at the first read (file written a moment ago, or held) is looked at again, at most four times, one busy window apart (`chat-history-rejudge.ts`). The holder is asked first and the file read second. The series ends when the turn is no longer cut off, a turn begins in this chat, the file grew while the chat already has a live item, or the chat entry is discarded.
- The flag travels as a field of the chat's status data; a new user message or a running status clears it.

## Also fixed (older defect, found by the reviews)

A chat whose process started before its earlier conversation was read lost that conversation for as long as the chat stayed loaded (start for Remote Control without a page open, and a start with a message). A finished read now seeds while the chat is only starting; no child exists yet at that point.

## Accepted limits

- An unreadable or half-written process registration reads as "not held" (narrow window, stated in `chat-session-holder.ts`).
- After four looks without a clear answer no line appears until the chat is loaded again.
- Growth is detected by the last item only. If a foreign process adds the result of an earlier one of two parallel steps and then dies, the line is right but that one step stays marked as failed until the chat is loaded again (closing doubt review, low, accepted).
- A re-read of a conversation larger than the read window can move the start of the window. Older messages a user had loaded are then dropped and must be loaded again; nothing is lost or doubled. This can happen at most four times per chat entry (closing doubt review, low, accepted).
- Task header at 600 px: the measurement found no defect (content width equals the 600 px viewport, the rightmost control ends at 588 px), so this unit adds the guarding test only.
- A read that fails or times out during a start leaves neither the earlier conversation nor a warning for that chat entry (older behaviour, unchanged).
- A thinking-only continuation after a turn that ended in text without a stop reason, or after a user stop, reads as finished (silent, never a false line).
- Outside Windows a reused process id cannot be told apart and counts as held.
- The stand-in CLI of the browser tests does not register itself as a session, so the registry probe is covered by unit tests only.

## External code review (two models, both "revise") and its reconciliation

- "A test asserts the tablet CI step, which is out of scope" (both, high): rejected. The file came into the reviewed diff through the merge of main; it belongs to the separate CI unit that the operator approved and that is merged.
- "A finished step without a reply should not read as interrupted" (one model, medium): rejected. It is the deliberate reading of "cut off before Claude answered"; a restart between two steps leaves exactly this file.
- "A later look can say interrupted under a stale conversation" (one model, medium): accepted and fixed. Verdict and displayed conversation now change together. When a chat process already exists (after a Remote Control reconnect), a conversation that grew stays as shown and gets no line.
- "Any notice line clears the unreplied state" (one model, medium): not a defect. Only the text of a user stop is ever mapped to that notice; a test now pins it (compaction, a cancelled request and a task notification after a finished step stay cut off).
- "The switch fix may remove the 44 px touch area on a phone" (one model, medium): not a defect. The touch area never came from the changed pseudo-element; measured at 390 px: Remote Control row 46 x 44, Settings rows 324 x 55 and 356 x 55. A test now asserts at least 44 x 44.
- Two low test points (44 px assertion in the pill test, validation in a seed helper): accepted.

## Confidence Calibration
- **Boundaries touched:** Claude Code's session file (read only), the process registry under the user's Claude folder (read only), the chat's status data between server and page (verbatim type mirrors).
- **Empirical probes run:** real Claude Code 2.1.357 in a throwaway temp folder: a start with resume and no message appends bookkeeping lines to the session file and registers under the pid the server spawned it with; this is why the second look compares the conversation and not size and time. Local session files (counts and line types only): of 237452 step results, 64 are followed by no reply, none of them in a turn marked as completed. Measured at 390 px before the fix: the knob of an off switch sat 7 px left of and above its track.
- **Test Completeness Ledger:** see the test results of this run; every behaviour above has a unit test, the main paths a browser test on desktop, phone and tablet.
- **Confidence-pattern check:** depth: five review rounds, the last one without findings on the delta; breadth: file shapes, process states and timing were attacked separately by an adversarial reviewer; integration: a manager-level test composes the history read, the holder probe, the start and the second look.

## Not in scope
- Running the tablet-touch browser project in CI (a workflow change; the operator decides it separately).
- Tablet pictures in the gated visual capture (a tool of another repository).
- The stop button: it already is a 28 px circle.

## Acceptance criteria
See `iterate-2026-12-23-chat-small-candidates/ac.json` (three added).
