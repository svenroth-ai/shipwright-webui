# Mini-plan: a message that waits behind a running turn can be edited or removed

Spec: `.shipwright/planning/iterate/2026-12-23-chat-edit-waiting-message.md`.

## Approach
Give every user line its own `uuid`; let the page ask the server to take a waiting message back; the server asks Claude Code with
`cancel_async_message` and acts only on its answer. The conversation changes only after `cancelled: true`.

## Slices
1. Protocol: `encodeUserMessage(content, uuid)`, `encodeCancelMessage(requestId, uuid)`; the parser already yields the replay's `uuid` and control responses.
2. Session and ledger: uuid per sent message; ledger match by uuid first; `takeBack(itemId, how, asker)`; open requests by request id with a 10 s limit; removal of the item through the existing removal path; `dropped(id)` on the ledger; meta field for "taking back unavailable".
3. Frames and socket: client frame `take_back`; a message to the asking socket only (text and image paths for Edit; a note code otherwise).
4. Stand-in CLI: hold, cancel, "already started", unsupported switch.
5. Client: actions on the waiting bubble, taking-back state, text and images into the field, the note; touch area.
6. Tests: vitest server and client; browser spec on three projects; live contract step.

## Alternative considered
The server holds a message sent during a turn and writes it only when the turn ends.

## Risks
- The undocumented request: capability fallback and live test.
- Files near the 300-line limit (`chat-session.ts` 290, `chat-protocol.ts` 273, `chat-reducer.ts` 259): new logic goes into a new module.

## After the plan reviews
The binding amendments T-1 to T-18 in the iterate spec replace the slices where they differ: own uuids and their announcements drive the waiting state; a taken-back item is patched (hidden or kept as "Not sent"), no removal frame; no server timer; a new module `chat-take-back.ts`; a reply route to the asking page; the history maps a user message taken mid-turn.
