# Iterate spec: a message that waits behind a running turn can be edited or removed

- **Run:** iterate-2026-12-23-chat-edit-waiting-message
- **Type:** feature (FR-01.86), complexity medium
- **Spec impact:** ADD seven criteria
- **Operator:** asked for it on 23 December 2026 ("eine wartende message sollte man noch editieren können")

## Problem

A message sent while Claude is working is written to Claude Code at once and shown as waiting (dashed bubble, "Waiting for Claude
to finish"). From then on the user cannot change or withdraw it.

## Probe (23 December 2026, Claude Code 2.1.357, scratch folder, small model)

A user line sent with its own `uuid` behind a running turn can be taken back:
`{"type":"control_request","request_id":…,"request":{"subtype":"cancel_async_message","message_uuid":<uuid>}}` is answered with
`{"subtype":"success","response":{"cancelled":true,"message_uuid":<uuid>}}`. The cancelled message never ran; the message queued
behind it ran and was replayed with `isReplay: true` and its own `uuid`. An unknown subtype is answered with `subtype: "error"`,
`error_code: "unsupported_request"`. Not probed: a cancel for a message the CLI has already taken from its queue (expected
`cancelled: false`), and a cancel while Remote Control is connected.

## What changes

### Server (server/src/chat/)

1. `encodeUserMessage` writes a `uuid` (random, made by the session) with every user line. The session keeps it with the item's
   ledger entry; it is never sent to the client. The replay of a message carries the same `uuid`: the ledger matches by `uuid`
   first and keeps its text match as the fallback.
2. A new client frame `take_back` with the item id. It is valid only for a user item that is still waiting (`queued`), was not
   typed on the phone (`remote`), and whose `uuid` the session knows; otherwise it is refused without writing anything. The
   session writes `cancel_async_message` with a request id of its own prefix and remembers which socket asked and whether it was
   Edit or Remove. One open request per item; a second is ignored while the first is unanswered.
3. The answer:
   - `cancelled: true`: the item leaves the conversation on every page (the existing way an item leaves), the ledger forgets it,
     and for Edit the asking page alone gets the message's text and its image paths back.
   - `cancelled: false`: nothing changes; the asking page gets a note for that item ("Claude has already started on this message").
   - an error with `unsupported_request`: the session marks taking back as unavailable (a meta field the client reads) and the
     asking page gets the same quiet note worded for that case. Any other error: the quiet note, nothing else.
   - no answer within 10 s, or the process ends first: the open request is dropped; the item stays as it is.
4. Order with the replay: when the CLI replays the message before the answer arrives, the item is no longer waiting; a later
   `cancelled: true` for it is ignored (it cannot happen by the CLI's own rules, but the item must never vanish after it ran).
5. The stand-in CLI (`fixtures/fake-claude.mjs` and its data file) holds a message sent during a turn until the turn ends,
   honours `cancel_async_message` for a held message (`cancelled: true`), answers `cancelled: false` for one it has started on,
   and has a switch to answer `unsupported_request`. The live contract test gains a step for the take back (not part of the
   default run).

### Client (client/src/components/chat/)

6. A waiting bubble of the user's own message shows two small actions beside "Waiting for Claude to finish": **Edit** and
   **Remove**. Mouse size on desktop, a 44 px touch area on touch devices (the pattern the chat's other small controls use).
   They are not shown for a message typed on the phone, and not once the session says taking back is unavailable.
7. Edit: the bubble shows that it is being taken back (actions disabled). On success the text goes into the message field: into
   an empty field as it is; before an existing draft, separated by an empty line. The message's pasted images are attached again.
   The field gets the focus on desktop (not on touch: no keyboard popping up by itself).
8. Remove: on success the bubble disappears; the field is untouched.
9. The note for "already started" appears under that bubble in the muted style of the waiting line, and goes when the bubble
   stops waiting. It is never an error colour.
10. A send that is armed while the page reconnects (unit 3c) is unaffected: it is not yet a waiting message.

## Not in scope

- Editing a message Claude has already started on.
- Reordering waiting messages.
- Taking back a message typed on the phone.

## Acceptance criteria

See `iterate-2026-12-23-chat-edit-waiting-message/ac.json` (seven added).

## Affected boundaries

- The stdin line of a user message (a new `uuid` field) and a new control request to Claude Code: an undocumented contract, as
  the rest of the chat's protocol; guarded by the capability fallback and the live contract test.
- The chat WebSocket: one new client frame, one new server-to-client message for the asking page, one meta field.

## Risks and how they are bound

| Risk | Bound |
|---|---|
| The `uuid` on the user line changes how the CLI treats a message | probed on 2.1.357; the fake and the unit tests pin the shape; the live test covers it |
| A message vanishes although it ran | only a still-waiting item can be removed; a replay wins over a late answer |
| A message is lost between conversation and field | the text is handed back only on `cancelled: true`, and only then does the item leave |
| An older Claude Code does not know the request | first `unsupported_request` hides the actions for the session |
| Two pages | the item leaves everywhere, the text returns only where Edit was pressed |

## Test plan

- Unit (vitest, server): encode with `uuid`; ledger match by `uuid` and by text; take back valid, refused (not waiting, remote,
  unknown), true, false, unsupported, timeout, process end, replay before answer; nothing written on a refusal.
- Unit (vitest, client): actions shown and hidden by state; Edit into an empty field and before a draft; images attached again;
  Remove; the note; touch area class.
- Browser (isolated stack, new `client/e2e/flows/chat-take-back.spec.ts`, desktop, phone and tablet-touch projects): Edit and
  Remove behind a running turn; "already started"; two pages; an unsupported CLI.
- Visual: the waiting bubble with its actions, the taking-back state and the note, desktop and phone.

## Further probes (23 December 2026, Claude Code 2.1.357, scratch folder)

- **Own messages are announced.** A user line that carries a `uuid` makes the CLI print `command_lifecycle` lines for it
  (`command_uuid` = our uuid; states seen: `queued`, `started`, `cancelled`, `completed`). Today's code treats an announced uuid
  as a message from another device (`chat-reducer-remote.ts`), so without a guard every local message would be added twice.
- **The replay carries the uuid we sent.**
- **Already started:** a cancel sent right after the message's replay is answered `cancelled: false` (no `message_uuid`). A cancel
  for a uuid the CLI never saw is answered `cancelled: false` too.
- **Mid-turn pickup:** during a turn with several tool calls, the first of two waiting messages was taken at the next tool
  boundary (its replay and `started` arrived mid-turn) and the turn's answer obeyed it. The second was cancelled before that:
  `command_lifecycle` `cancelled`, then `cancelled: true`; it never ran.
- **Session file:** the cancelled message left only a `queue-operation` `enqueue` line (no `user` line), so the history after a
  restart does not bring it back. The message taken mid-turn was written as an `attachment` of type `queued_command`, NOT as a
  `user` line: the server's chat history does not map that shape today, so such a message is missing after a restart
  (existing defect, fixed here, T-16).
- Not probed: a cancel while Remote Control is connected; a waiting slash command.

## Amendments after the plan reviews (binding; they replace the points above where they differ)

- **T-1 (own uuids).** The session knows the uuids it issued. An own uuid is never a remote message: the check runs before the
  remote rule. `command_lifecycle` for an own uuid drives the message: `started` ends its waiting state (authoritative, before
  any text match); `cancelled` means taken back (T-5). The text ledger stays as the fallback for a CLI that prints no lifecycle
  lines; a replay that carries a uuid matches by that uuid or not at all (text match only for a replay without uuid).
- **T-2 (how a message leaves).** No removal frame exists and none is added. A taken-back user item is patched through the
  existing item update: `takenBack` with one of two values, `"hidden"` (pages do not show it) or `"kept"` (shown as "Not sent",
  T-3), and `takingBack: true` while a request is open (actions disabled on every page). The wire mirror of both type files and
  the server's reference client are updated together. A hidden item's text is cleared in the same patch.
- **T-3 (the text is never lost).** For Edit the answer `cancelled: true` first turns the item into `takenBack: "kept"`: the
  bubble reads "Not sent" and offers **Restore** (put it into the message field) and **Remove**. The asking page, when it is
  still connected, gets the hand-back at once (text and image paths), applies it and acknowledges; the acknowledgement turns
  the item to `"hidden"`. In the usual case the kept state is never seen. If the asking page is gone, the kept bubble stays for
  any page: Restore asks the server for the hand-back, applies it and acknowledges. Remove on a kept bubble hides it.
- **T-4 (no timer on the server).** An open request stays until Claude Code answers or the process ends; a late `cancelled: true` (Extended after the reviews: at process end a message that never ran becomes "Not sent", see the last section.)
  is honoured. Ten seconds without an answer only change the page: a quiet line "Claude Code has not answered yet" at the bubble.
  Open requests are cleared when the process ends and when the session is revived; `takingBack` is cleared with them.
- **T-5 (evidence).** Only two things beat `cancelled: true`: a `started` announcement for this uuid, or a replay carrying this
  uuid. A waiting flag that was cleared by inference (an older message confirmed by position, a turn end) does not. A
  `cancelled` announcement for an own uuid that the chat did not ask for is treated as taken back with the item kept (T-3).
- **T-6 (what is handed back).** The session keeps, per sent message, its uuid, the clean text and the full image paths, and hands
  back exactly that; never the item's text, never a re-parse of the written line. A waiting user item is skipped by the size
  budget's eviction.
- **T-7 (capability).** The parser carries `error_code` of a control response. `unsupported_request` marks taking back as
  unavailable for the session (meta field); the mark is reset when the session is revived with a new process.
- **T-8 (own module).** Open requests, message records and undelivered hand-backs live in a new module (`chat-take-back.ts`),
  with request ids of the prefix `tb-`. The control-response handler asks it first; it is never touched by the interrupt cleanup.
- **T-9 (answer to one page).** `chat-ws.ts` passes a reply function through the manager's handler into the frame context. On
  the page the reply is handled beside `error` and `pong`, before the sequence check, into a queue keyed by item id.
- **T-10 (always an answer).** Every take back gets exactly one reply to its asker with the item id: taken, already started,
  unavailable, or already being taken back. A refused frame (not waiting, typed on the phone, unknown) is answered the same way.
  If the line cannot be written the open request is dropped and the asker is told.
- **T-11 (repeated send).** Client ids of taken-back messages are remembered; a repeated send with such an id is answered with an
  explicit code so the page settles its pending state. A page whose pending send turns `takenBack` settles it as well.
- **T-12 (no surprise send).** A hand-back is inserted into the message field only when no send is pending, unconfirmed or armed.
- **T-13 (images).** Handed-back images are attached again without a second upload. If the merged draft would pass the limit of
  ten, the text and as many images as fit are restored and a quiet line names how many were left out; the same for an image
  file that is no longer there.
- **T-14 (stand-in and live test).** The stand-in records a user message when its turn starts, carries and replays the uuid,
  prints the lifecycle lines for it, keeps an explicit queue, honours a cancel, can take a waiting message at a tool boundary,
  and can answer `unsupported_request`. The live contract test's step for stdin messages sends a uuid and expects the lifecycle
  lines; a take-back step is added. Neither is part of the default run.
- **T-15 (limit, stated).** A message sent while the chat is still starting shows no waiting line and no actions, as today.
- **T-16 (history).** The server's chat history maps a `queued_command` attachment whose prompt is a text typed by the user to
  a user message at its place. Hand-backs of agents and task notifications use the same attachment type: they are told apart by
  the attachment's own origin fields (read the real shapes in a session file first; fixtures are synthetic, never copied), and
  when it cannot be told the entry is not shown as a user message.
- **T-17 (why not hold on the server).** Claude Code takes a waiting message at the next tool boundary of the running turn
  (probe above). A server that held the message until the turn ends would take that away, and its failure mode is a message
  that is never sent; here the failure mode is a missing convenience.
- **T-18 (Remote Control).** Unprobed with Remote Control connected. The actions stay available; the conversation changes only
  on Claude Code's own `cancelled: true`.
- **Remove stays** beside Edit (operator asked for editing; Remove costs little once Edit exists).

## Internal Plan Review
- **Ran:** yes (opus-plan-reviewer, opus). 16 findings: 6 high, 8 medium, 2 low.
- **Status:** all taken: F1 no removal path (T-2), F2 own uuids taken for phone messages (T-1, confirmed by probe), F3 late answer
  (T-4), F4 inferred confirmation (T-5), F5 disconnected asker (T-3), F6 what can be restored (T-6, T-13), F7 error code (T-7),
  F8 routing (T-8), F9 reply route (T-9), F10 stuck state (T-2, T-10), F11 client id (T-11), F12 send in flight (T-12),
  F13 everyday case (probed), F14 history and stand-in (probed, T-14, T-16), F15 (T-15), F16 file limits (T-8).

## Internal Architecture Review
- **Ran:** yes (architecture-internal-reviewer, opus). 9 findings: 3 high, 2 medium, 4 low. Verdict: build option 1.
- **Status:** taken: uuid and announcements (T-1), late answer (T-4), lost text (T-3), missing removal mechanism solved by a state
  patch (T-2), unknowns probed (above; Remote Control left unprobed, T-18), error code and own module (T-7, T-8), the reason for
  option 1 recorded (T-17). Remove kept by decision.

## External Plan Review
- **Verdicts:** glm = no verdict line · openai = revise.
- **Reconciliation:** replay uuid (probe: it is ours; T-1); late answer and unknown outcome (T-4); lost draft on disconnect
  (T-3); uuid-or-nothing matching (T-1); live probes at the dequeue boundary (done, except Remote Control); image limit
  (T-13); several waiting messages (probe, stand-in and tests); feedback for a second request (T-2, T-10); item ids resolved
  inside the task's own session only (it is so today: a frame reaches one task's session); image paths are the ones the page
  sent earlier.

## Architecture Review
- **Verdicts:** openai = approve · glm = revise (prefers holding the message on the server).
- **Findings and reconciliation:** glm's alternative is rejected for the measured reason in T-17. No other finding.

## Built differently from the plan (for the reviews to judge)
- **T-1, matching own messages:** "match by uuid or not at all" holds once Claude Code has shown that it honours our uuids (an own `command_lifecycle` line or a replay carrying one). Before that the text comparison stays, because an existing test (`chat-session.remote.test.ts`, "a user line whose uuid was not announced is an ordinary line and takes the ledger path") and older versions of Claude Code depend on it.
- **Point 9, the "already started" note:** in the usual order the replay arrives before the `cancelled: false` answer, so the bubble has stopped waiting when the note is due and the planned rule ("the note goes when the bubble stops waiting") would never show it. Built: a note that arrives while the bubble waits goes when waiting ends; one that arrives after stays until that turn ends.
- **Two client requests instead of one:** `take_back` and `take_back_done` (the acknowledgement of T-3).
- **Other errors than "not supported"** read "Claude Code could not take this message back".
- **The stdin line of a user message** carries `session_id` beside `uuid` (the real Claude Code expects the pair; pinned by a unit test).
- **Live contract test** lives in its own file `chat-cli-contract-take-back.live.test.ts` (listed in `scripts/live-test-manifest.ts` and `docs/live-tests.md`); the existing live file is unchanged.

## Confidence Calibration
- **Boundaries touched:** the stream-json line protocol to Claude Code (a `uuid` on every user line, the control request `cancel_async_message`, `command_lifecycle` lines for own messages); the chat's WebSocket frames (two new client requests, new item fields, mirrored in `client/src/types/chatWire.ts`); the read of the session file for the history (a user-typed `queued_command` attachment).
- **Empirical probes run:** three probes against Claude Code 2.1.357 before the build (see "Probe" and "Further probes"); after the build the live contract test `chat-cli-contract-take-back.live.test.ts` against the installed Claude Code: 2 passed (a message with a uuid is announced and replayed with it; a waiting message is cancelled and never runs, a started one answers `cancelled: false`); seven browser tests against the isolated stack with the stand-in CLI.
- **Test Completeness Ledger:**

| Behaviour | Status | Evidence |
|---|---|---|
| Edit: the message leaves without running, text and images return to the field before the draft | tested | browser `chat-take-back.spec.ts` "Edit puts it back into the field before the draft, and it never runs"; `ChatPane.takeback.test.tsx` "goes before an existing draft ...", "attaches the images again without an upload ..." |
| Remove: the message leaves without running, the field stays as it is | tested | browser "Remove takes it away and leaves the field as it is; the message behind it still runs"; `chat-take-back.test.ts` "Remove: the item is hidden at once and no text goes back" |
| A message Claude has started on stays and runs, with a quiet note | tested | browser "a message Claude has already started on stays, with a quiet note"; `chat-take-back.test.ts` "cancelled: false changes nothing and says already started", "a replay or a started line beats a later cancelled: true ..." |
| No actions on a phone message or when Claude Code cannot take back | tested | browser "a version that cannot take a message back offers neither action after the first try"; `ChatPane.takeback.test.tsx` "offers none on a message from the phone ..."; `chat-take-back.test.ts` "unsupported_request marks the capability ..." |
| Two pages: the message leaves both, the text returns only where Edit was chosen | tested | browser "with two pages the message leaves both ..."; `chat-take-back.ws.test.ts` "only the page where Edit was pressed gets the hand-back ..." |
| The asking page is gone: "Not sent" with Restore and Remove on any page | tested | browser "when the asking page is gone the message reads Not sent ..."; `chat-take-back.test.ts` "Restore from another page hands the kept text back; Remove hides it" |
| A message picked up mid-turn is in the history after a restart | tested | browser "a message picked up mid-turn is still there, at its place, after a restart"; `chat-history-queued.test.ts` (2 tests) |
| Own uuids never read as phone messages; no second item | tested | `chat-take-back.test.ts` "an own uuid announced and then replayed adds no second item and no remote mark" |
| No timer: a late `cancelled: true` is honoured; an inferred confirmation does not beat it | tested | `chat-take-back.test.ts`, the two tests of those names |
| Every request gets one answer: busy, refused, line not written, process ended first | tested | `chat-take-back.test.ts` "one open request per message ...", "refuses a message that does not wait ...", "a line that cannot be written ...", "the process ending first ..." |
| A hand-back never overwrites a pending or armed send; ten images at most | tested | `ChatPane.takeback.test.tsx` "waits while a send is pending ...", "waits while a send is armed ...", "keeps ten images at most ..." |
| The stand-in CLI behaves as the probes measured | tested | `chat-fake-claude.take-back.test.ts` (3 tests) |
| The real Claude Code keeps the contract | tested (live, on demand) | `chat-cli-contract-take-back.live.test.ts`, 2 passed on 23 December 2026 against 2.1.357 |
| The composition: page, server, engine and stand-in CLI together | tested (integration) | the nine browser tests of `chat-take-back.spec.ts` |
| A message that never ran is "Not sent" when the process ends; an open Remove is fulfilled, an open Edit handed back or kept | tested | `chat-take-back.process-end.test.ts`; `chat-take-back.delivery.test.ts` (carried to the next entry); browser "[die-while-waiting]" test in `chat-take-back.spec.ts` |
| A started line or own replay that arrives after the end undoes that inference | tested | `chat-take-back.process-end.test.ts` (lifecycle line and replay, each for waiting, open Remove, open Edit; an announced cancel is not undone); `chat-take-back.delivery.test.ts` (idle end, then a late started) |
| A held hand-back is dropped on removal or while disconnected; a busy Restore shows a note | tested | `ChatPane.takeback.stale.test.tsx` |
| A phone turn leaves a later idle command to be confirmed | tested | `chat-take-back.evidence.test.ts` "that picks up a waiting message leaves a later idle command to be confirmed by its own turn" |
| Take back while Remote Control is connected | untestable (`requires-external-nondeterministic-service`) | needs the Remote Control bridge and a phone; the actions stay offered (T-18) and the answer is honoured whatever it is |
| Several waiting messages, the newer one started first: the older one keeps waiting and keeps its actions | tested | `chat-take-back.test.ts` (out-of-order start), browser `chat-take-back.spec.ts` with the stand-in switch `[newest-first]` |
| A hand-back is delivered once: double press, two pages, lost acknowledgement | tested | `chat-take-back.test.ts` (two Restore requests before the acknowledgement, one page and two pages), `ChatPane.takeback.test.tsx` (two hand-backs for one message) |
| A "Not sent" message survives the end of its chat entry (process exit, idle end) | tested | `chat-take-back` manager test with no page attached |
| A cancel that Claude Code announced counts even when its answer never comes | tested | `chat-take-back.test.ts` (announced then process end; announced then error answer) |
| How the real Claude Code orders a waiting slash command against a plain message | untestable (`requires-external-nondeterministic-service`) | not probed; since the fix below the order no longer matters: each message is confirmed by its own uuid |

- **Confidence-pattern check:** depth: every evidence rule of T-5 (started, replay, inferred, late true) has a test of its own; breadth: each of the seven criteria has a browser test and at least one unit test; the real CLI was asked once more after the build. Not shown: the behaviour with Remote Control connected, and an older Claude Code that writes neither `rowSource` nor an origin on a `queued_command` (such a message would be missing from the history after a restart, as before this change).

## Code, doubt and external review: findings and what was done
Code review at a87585535: reject. Doubt review: five doubts. External code review: openai revise, glm approve. All in one round of fixes (commits 64cc18309, b22c4d1c2, 907bca3b9, f166dda8a).
- **High, fixed (doubt, code, openai):** a double press on Edit or Restore, or two pages pressing Restore, put the text into the field twice or into two fields. The server now reserves a hand-back for one page until it is acknowledged or that page disconnects, other requests are answered busy; the page puts a text in once and only acknowledges after that; the buttons are disabled from the press to the answer.
- **Medium, fixed (doubt, code):** a "Not sent" message was lost when its chat entry was discarded (process exit with no page attached, idle end, making room). Kept messages are now carried to the task's next entry. **Limit, stated on purpose:** they are held in memory and do not survive a restart of the Command Center.
- **Medium, fixed (doubt, code):** a cancel that Claude Code had announced was forgotten when the process ended or answered with an error before its answer. The announcement is remembered on the open request and then counts as taken.
- **Medium, fixed (doubt):** with several waiting messages, the start of a newer one confirmed the older ones by position; the older one lost its actions and a take back said "already started". Once Claude Code has named one of our uuids, every confirmation takes only the message it names. Consequence: a waiting message that Claude Code drops without a line stays waiting until the process ends.
- **Medium, fixed (code, openai):** the stored text of a settled message is dropped when its turn ends; the cap on remembered uuids never evicts a waiting, kept or open one.
- **Medium, fixed (openai):** in the history, an explicit human origin decides; the text-prefix filter only applies when the origin is missing. A typed message that starts like a notification is kept.
- **Low, fixed:** a take back refused before it reaches the chat answers with the message's id (doubt); the taken-back check runs before the image check on a repeated send (openai); `confirmedThisTurn` is set only for a found uuid (glm); the browser helper no longer swallows a failed tab click (glm); each button is tied to its message for screen readers and a keyboard Remove moves the focus to the message field (code); the outdated comment in `chat-reducer-remote.ts` is corrected (code).
- **Low, not changed (glm):** a hidden message does not close the row group around it: the rows before and after a message that never ran belong to the same turn.
- **Known limit, accepted:** if an acknowledgement is lost and the user empties the field before pressing Restore again on the same page, the page only acknowledges and the text is not put in a second time. It needs a lost frame, a manual clearing of the field and a second press; the alternative (putting the text in again) is the duplication fixed above.
- **Order of work, for the record:** the server fixes of this round were written before their tests; the builder then showed the new tests red against the committed sources in a scratch copy (16 failed).
- **Live contract test** against Claude Code 2.1.357 after the fixes: 2 passed.

### Confirming round at 3ee39c0a7 (after the merge of main) and second round of fixes
Spec review: pass (three low notes). Code review: pass (one low). Doubt review: one medium, four low. These three replies were written in a shape the recorder does not take (the prompt named the wrong keys); they were put into the recorder's keys with their text unchanged and recorded, the originals are kept beside the run. Fixes in commits ce74cb338, a84f36794, e0135f9cf and the wording commit after them.
- **Medium, fixed (doubt):** a message that still waited when the Claude Code process ended looked like a sent message and vanished when the chat entry was rebuilt, because it never ran. Once Claude Code has named one of our uuids, such a message becomes "Not sent" with Restore and Remove at process end and is carried to the next entry; an open Remove is fulfilled, an open Edit hands the text back to its page or keeps the message. Probe against Claude Code 2.1.357 on 23 December 2026: a message that was enqueued and never started does not run when the session is resumed, so Restore cannot send it twice. Without a named uuid the earlier behaviour stays.
- **Low, fixed (doubt):** a hand-back held behind a pending send is dropped when the message is removed meanwhile, on this page or another.
- **Low, fixed (doubt, spec):** Restore answered `busy` shows the quiet note "This message is being restored" on the "Not sent" bubble. The wording names no page, because the reservation can also be this page's own.
- **Low, fixed (doubt):** the end of a turn started from the phone resets the per-turn confirmation flag, so a later idle command is confirmed and the chat can rest.
- **Low, fixed (code):** a hand-back whose reply arrives together with the closed connection is not stored; the text stays kept on the server.
- **Known limit, accepted (doubt):** if a page has put the text into its field and loses its connection before its acknowledgement arrives, another page can restore the same text before the first reconnects; the text is then in two fields. The server cannot tell this from a page that never received the text, and no text is lost.

### Round at 704e57e4b and third round of fixes
Spec review: pass. Code review: pass (two low). Doubt review: one medium. Fix in commit 857168791. A second change (4f042c05e: report the end of the process on `close` instead of `exit`) was reverted after the closing round, see below.
- **Medium, fixed (doubt, code):** the end of the session was decided before the last output of Claude Code was read, so a message Claude had just started could read "Not sent" and run a second time through Restore. The fix: a take made by inference at process end is undone when a started line or an own replay for that message arrives afterwards (the bubble is an ordinary sent message again; a page that already got the text keeps its field and sees "Claude has already started on this message"; the wire value is `takenBack: "none"`, sent in a patch only). Output that arrives after the end is still read, so the proof is applied whenever it comes while the entry exists.
- **Residual limit, stated:** a late proof for an entry that was already discarded and rebuilt cannot be applied; the message then reads "Not sent" although Claude started on it in its last moment.
- **Low, accepted (code):** the note "This message is being restored" stays until the next press, the end of a turn or the removal of the message; when the reserving page left without acknowledging, the note is briefly out of date. Restore and Remove stay usable and a press clears it.

### Closing round at 8b2016925
Code review: pass (one low). Doubt review: one medium. Both name the same defect of 4f042c05e: between `exit` and `close` a message sent to an idle chat was half accepted (bubble shown as sent, field emptied) and never reached Claude, where before it started a new process. That commit is reverted; the end of the process is reported on `exit` as before this unit. The undo of the third round does not need it.
