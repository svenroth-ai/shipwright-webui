# Mini-plan: withdrawn requests, new status lines, reconnect send, strip layout (iterate-2026-12-23-chat-unknown-lines-reconnect)

Spec: `.shipwright/planning/iterate/2026-12-23-chat-unknown-lines-reconnect.md` (W-1 to W-3, P-1, N-1, V-1, S-1, R-1, D-1, E-1, H-1, G-1).

## Approach
The four lines are parsed where every CLI line is parsed and turned into what the chat already has: an item patch (a decision state) and notices. No new frame type goes to the browser. The waiting send lives in the client's send hook. The strip and the description line are presentation only. The order at the process limit is one more key in the existing pure pick function.

## Slices
1. **Parser** (`server/src/chat/chat-protocol.ts`): a `control_cancel_request` line with a string `request_id` becomes event `request_withdrawn`; without one it is a diagnostic. `system/vcs_state_changed` joins `IGNORED_SYSTEM`. `system/code_change_published` and `system/notification` become events `published` and `cli_notice` with every field type-checked and clipped; a line of either kind without its key field (`url`, `text`) is ignored. If the file would pass 300 lines, the three status parsers move into the existing status parser module.
2. **Session state** (`chat-session.ts`, `chat-session-status.ts`, `chat-types.ts`): new decision state `withdrawn`. On `request_withdrawn` the item `req:<id>` moves from `pending` to `withdrawn`, the pending answer bookkeeping for that id is dropped, nothing is written to the child; any other state or an unknown id is a no-op. `hasPending()` reads `state === "pending"` already; a test pins it. The two notices go through one bounded once-per-key set next to the known-kinds set (cleared when the session ends): `published` keyed by address, `cli_notice` keyed by `key`. Notice text is built on the server from clipped fields; the address travels as its own optional field of the notice so that the client decides about the link.
3. **Wire mirror** (`client/src/types/chatWire.ts`): `withdrawn` and the notice's optional `href`; the drift guard test covers both.
4. **Client, withdrawn** (`ChatStep.tsx`, the card host): a withdrawn item renders the muted line "No longer needed" with status `done`, never `error`; the sticky card shows only for `pending`. Any decision state the client does not know is treated as decided.
5. **Client, notices**: a notice with `href` renders its text and, when `new URL(href).protocol === "https:"`, the address as a link with the chat's link policy (`target=_blank`, `rel=noopener noreferrer`); otherwise the address as plain text. `cli_notice` text has a trailing ` · ctrl+<key> to ...` hint removed on the server.
6. **Waiting send** (`useChatSend.ts`): when `send()` is asked while the pane is mounted and the socket is not ready, the frame is kept as the one waiting send (same `clientId`), the field shows it as pending, and an effect sends it when `ready` turns true; a ten-second timer turns it into the existing "not connected" problem with the draft kept. Dropped on unmount and when the task is closed. Never more than one waiting send; a second press is ignored while one waits.
7. **Strip row** (`ChatRunning.tsx`, `chat.css`): the list becomes a wrapping flex row with a column gap; an entry may shrink to a minimum width and ellipsis; on touch the 44 px hit area stays (existing rule kept).
8. **Description line** (`StepDetail.tsx`, `stepKind.ts`): `description` is taken out of the printed input and shown as a muted line above the input block; the copy of the input stays the command only.
9. **Process limit** (`chat-room.ts`): the pool is narrowed first to resting chats without Remote Control when any exists, then the existing two keys apply. `RoomEntry.session` picks one more read-only field that says whether Remote Control is on.
10. **H-1, G-1**: reproduce in the isolated stack; fix only as the spec allows; report.
11. **Fixture and tests**: `fake-claude.mjs` gets prompts that emit each of the four lines (an interrupt while a permission is open already exists; add "decided elsewhere"); unit tests per slice; browser specs on three projects; `architecture.md` and `component_inventory.md` only as far as their guards demand, within the byte ceiling.

## Alternative considered
A separate frame type and a separate client store for "CLI notices". Rejected: the chat already has notices with levels, bounded and replayed on reconnect; a second channel would need its own replay and limits.

## Risks
See the spec. Added: the pending-answer bookkeeping must be dropped on withdrawal, or a later `control_response` write for that id would reach a CLI that no longer waits for it.
