# Iterate spec: a message that waits behind a running turn can be edited or removed

- **Run:** iterate-2026-12-23-chat-edit-waiting-message
- **Type:** feature (FR-01.86), complexity medium
- **Spec impact:** ADD five criteria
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

See `iterate-2026-12-23-chat-edit-waiting-message/ac.json` (five added).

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
- **T-4 (no timer on the server).** An open request stays until Claude Code answers or the process ends; a late `cancelled: true`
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
