# Chat: withdrawn requests, new status lines, reconnect send, strip layout (FR-01.86)

Run: iterate-2026-12-23-chat-unknown-lines-reconnect · type: change · complexity: medium (the classifier said small; raised because the change spans the line parser, the session state, the socket and three visible places)

## Why

The operator saw "Claude Code sent a status line this version does not know" for four kinds of lines. A probe at the installed CLI (2.1.357, throwaway folder, synthetic content) reproduced all four. One of them is not cosmetic: the CLI withdraws an open permission request or question, and the chat keeps the card open although nobody can answer it any more. Besides that: a message sent in the moment the page reconnects after "Stop chat session" is refused; the running strip stacks every agent and shell in its own row; a step's description reads raw; and a chat with Remote Control is ended as readily as any other at the process limit.

## Findings of the probe (binding for the build)

| Line | Shape (synthetic values) | When | What the chat does |
|---|---|---|---|
| `control_cancel_request` | `{"type":"control_cancel_request","request_id":"<id of the can_use_tool request>"}`; no other field | the turn is interrupted while a request is open, or the request was decided elsewhere (a hook; by inference a Remote Control client) | W: the item `req:<request_id>`, if still pending, becomes `withdrawn`; nothing is sent back; an unknown id is ignored |
| `system` / `vcs_state_changed` | `kind` (commit, push, merge, rebase), `branch`, `cwd`, `uuid`, `session_id`, `written_at` | a shell command of the session changed the repository | ignored; the tool line already shows the command |
| `system` / `code_change_published` | `provider`, `url`, `repo`, `identifier`, `action` (open set: created, closed, pushed, ...), `branch` (optional), `uuid`, `session_id`, `written_at` | a pull or merge request was created or touched by the session | P: one quiet notice per `url` |
| `system` / `notification` | `key`, `text`, `priority`, `uuid`, `session_id`, `written_at` | the CLI's own notice for the user, for example a failing hook | N: one quiet notice per `key` |

Not reproduced: an answer given on the phone over Remote Control. That it arrives as the same `control_cancel_request` is an inference, stated as such.

## Requirements

- **W-1** A withdrawn request cannot be answered: the card leaves the place above the message field and the item shows one muted line ("No longer needed"), not the error colour. The tool may have run, so the line never says "denied".
- **W-2** Nothing is written to the CLI for a withdrawn request. A late answer from a second tab for a withdrawn item is refused like an answer to any decided item.
- **W-3** `hasPending()` no longer counts a withdrawn item (it feeds the eviction choice and the reconnect logic).
- **P-1** `code_change_published` becomes one info notice: provider, repository and number as text, and the address as a link only when it parses as `https:`; otherwise as plain text. Fields come from command output and are untrusted: text only, clipped, never markup. One notice per address for the life of the session, bounded like the known-kinds set.
- **N-1** `notification` becomes one info notice with its text, clipped, once per `key`; a trailing terminal hint of the form " · ctrl+<key> to ..." is removed. A notice without text is dropped.
- **V-1** `vcs_state_changed` joins the ignored system kinds.
- **S-1** A send asked for while the socket of a mounted chat is not ready (the page reconnects after "Stop chat session" or after a lost connection) waits and goes out once the socket is ready, exactly once, with the same client id; if the socket is not ready within ten seconds the draft stays and the chat says so. A message is never lost and never sent twice. The existing rules for a closed task, a pending send and an unconfirmed send stay.
- **R-1** The running strip shows its entries side by side in one row that wraps, below the working line; each entry keeps its icon, name (ellipsis when long) and progress, stays a control where its step is known, and on touch reacts within 44 px in height.
- **D-1** In a step's detail the tool call's `description` is not printed inside the input block; it stands above it as its own muted line.
- **E-1** At the process limit, among the resting chats that may be ended, one with Remote Control switched on is chosen only when no other is left; within each group the existing order holds (no open page first, then longest without activity).
- **H-1** Find out why a capture showed "Draft" and "Start" in the page header while a turn ran. Fix it here only if it is a defect of the chat and the fix is small; otherwise report.
- **G-1** Check that `GET /api/chat/:taskId/remote` answers a same-site request on plain http without an Origin header. Report; fix only if it refuses a legitimate request.

## Out of scope

Codex chat, tablet rules in the gated capture, the tablet-touch project in CI, the header overflow at 600 px, the switch knob on a phone, a notice for a turn interrupted by a restart, joining results across pages.

## Spec Impact

MODIFY FR-01.86: one criterion changed (AC79, order at the process limit), six added.

## Affected Boundaries

- CLI stdout line parser (`server/src/chat/chat-protocol.ts`): one new line type, three system subtypes. Untrusted input: every field is type-checked and clipped.
- Wire to the browser (`ChatItem.state`, notices): one new decision state `withdrawn`; mirrored in `client/src/types/chatWire.ts` (DO-NOT #7 drift guard).
- WebSocket send path (`useChatSend`, `useChatSocket`).

## Verification

Unit tests per requirement on server and client; the contract fixture `fake-claude.mjs` learns to emit the four lines; browser specs for the withdrawn card, the two notices, the waiting send and the strip row on chromium, mobile-chromium and tablet-touch; full suite in WSL; gated visual capture of the withdrawn line, the two notices, the strip row and the description line.

## Risks

- A `withdrawn` state that a client of an older build does not know: the client must treat any unknown decision state as decided, not as pending.
- The waiting send must not fire into a chat that was replaced meanwhile (another task, a closed task): it is bound to the mounted pane and its task and dropped on unmount.
- Notice flooding by a hook that fails every turn: once per key bounds it.
