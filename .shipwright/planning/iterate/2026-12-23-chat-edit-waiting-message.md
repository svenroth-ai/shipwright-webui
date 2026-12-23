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
