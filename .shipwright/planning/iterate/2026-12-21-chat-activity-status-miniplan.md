# Mini-Plan: chat-activity-status

Spec: `.shipwright/planning/iterate/2026-12-21-chat-activity-status.md`

## Steps

1. **Fixtures and parser (server).** Sanitised copies of the captured lines under `server/src/chat/fixtures/`. `chat-protocol-status.ts` parses `task_*`, `background_tasks_changed`, `task_summary`, `bridge_state`, `command_lifecycle`; `chat-protocol.ts` routes to it, adds `uuid` to `user_replay`, `encodeRemoteControl`, and moves three subtypes to `ignored`. Tests first, one per shape plus malformed variants.
2. **Model.** `chat-types.ts` and the client mirror `types/chatWire.ts`: `task` on tool items, `remote` on user items, `background`, `activity`, `remote` on the meta. Mirror test updated.
3. **Reducer and session.** Task linking map, background list, activity text, remote user messages bypassing the ledger, one quiet notice per unknown kind, clean-up at session end.
4. **Remote Control state machine.** `chat-remote.ts` (wish, effective wish, request id tracking, url host rule, transitions). `chat-manager.ts` calls it after a spawn, on the control response, on `bridge_state`, on exit. `ChatDeps` gains the setting reader.
5. **Route and setting.** `GET`/`POST /api/chat/:taskId/remote` in `chat/routes.ts` (or a sibling file when the 300-line rule asks for it); `chatRemoteControl` in the settings type, validation and client mirror.
6. **Stand-in CLI.** `fake-claude.mjs` answers `remote_control`, emits `bridge_state`, and plays the three new prompts.
7. **Client, activity.** `chatToolSummary.ts`, `ChatActivity.tsx` step for a task, `ChatRunning.tsx`, working line text, `chat.css`.
8. **Client, Remote Control.** `useChatRemote`, `RemoteControlRow`, the bubble label, the setting toggle.
9. **Live contract test, browser flows, docs.**

## Alternative considered

Switch Remote Control over the chat's WebSocket (`set_remote` frame) and read the state from the chat meta only. Rejected: the info panel must not import the chat components (fence test) and is shown where no chat socket is open (phone tabs, Mission tab with the terminal in the middle); a second socket per panel costs more than a polled read of one small object.

Start the chat with `claude --remote-control` in a pty instead of a control request. Rejected: that is the terminal, which the task already offers through the View row; the point is to stay in the chat.

## Risks

- **The control message is undocumented.** Mitigation: live contract test, failure shows as `failed` in the row with the CLI's text, the terminal stays available.
- **A reply to a superseded request flips the state.** Mitigation: only the latest request id counts (E-5), unit-tested.
- **A remote message confirms a queued local one.** Mitigation: E-4, unit-tested with a queued message present.
- **A link to somewhere else.** Mitigation: host rule on the server and again in the client.
- **File sizes.** `chat-manager.ts` (293) and `chat-session.ts` (297) are at the 300-line rule: new logic goes into `chat-remote.ts` and small helpers, the two files only gain call sites, with compensating extraction where needed. No bloat-baseline entry is raised.

## Revision after the plan reviews

The spec's section "Engineering criteria, revised after the four plan reviews" (R-1 to R-16) overrides the steps above where they differ. In short: the Remote Control state is not in the chat meta and lives in a store beside the manager's entries (R-2, R-3); the new row replaces the panel's existing read-only row for chat tasks (R-1); bridge lines are gated by wish, state and epoch and connecting times out (R-4, R-5); a remote turn confirms no local message and marks its requests (R-7, R-8); the task link map survives the turn (R-10); the activity half is built and committed first (R-16).
