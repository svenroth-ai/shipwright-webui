# Iterate Spec: chat-activity-status

- **Run ID:** iterate-2026-12-21-chat-activity-status
- **Type:** feature
- **Complexity:** medium (classifier: small with `touches_auth`; raised by the scout: the change spans the CLI line parser, the chat model both packages mirror, a new HTTP route, a new setting and three client areas, and it depends on a control message the CLI does not document)
- **Status:** in progress
- **Series:** follow-up unit 1 of the native-chat feature (FR-01.86; PRs #777 to #790)

## Goal

Two things the chat lacks against the terminal, both named by the operator as blocking daily use:

1. **Remote Control.** A chat session can be switched to Remote Control from the info panel without leaving the chat, and a setting switches it on for every chat. The session then appears in the Claude mobile app, and what is typed there shows up in the chat.
2. **What is running.** The chat shows that an agent or a background shell is working, what it is doing, and what an agent returned. Status lines of the CLI that the chat does not use no longer appear as warning boxes.

## Background (measured on 21 December 2026, CLI 2.1.353)

A headless chat process (`claude -p --input-format stream-json --output-format stream-json ...`, the chat engine's own argv) accepts on stdin:

```
{"type":"control_request","request_id":"rc1","request":{"subtype":"remote_control","enabled":true}}
```

and answers

```
{"type":"control_response","response":{"subtype":"success","request_id":"rc1","response":{"session_url":"https://claude.ai/code/session_<id>","connect_url":"https://claude.ai/code?environment=","environment_id":"","bridge_epoch":1,"bridge_session_id":"cse_<id>","keeps_session_on_exit":false}}}
```

followed by `{"type":"system","subtype":"bridge_state","state":"ready"}` and `{"type":"system","subtype":"bridge_state","state":"connected","bridge_epoch":1,...}`. `enabled:false` is answered with `{"subtype":"success","request_id":"rc2"}`. The operator saw the session in the mobile app and sent two messages from the phone. Each arrived as:

```
{"type":"command_lifecycle","command_uuid":"<U>","state":"queued",...}
{"type":"command_lifecycle","command_uuid":"<U>","state":"started",...}
{"type":"system","subtype":"init",...}
{"type":"user","message":{"role":"user","content":[{"text":"...","type":"text"}]},"parent_tool_use_id":null,"uuid":"<U>","isReplay":true,"origin":{"kind":"human"}}
... assistant lines, result ...
{"type":"command_lifecycle","command_uuid":"<U>","state":"completed",...}
```

The user line's `uuid` equals the `command_uuid`. A message written to stdin in the same session produced no `command_lifecycle` line. The subtype `remote_control` was found in the CLI binary; it is not in the documentation (same class of risk as the rest of the control subset, see `chat-protocol.ts` header).

Other lines captured from real sessions that the chat today reports as "does not understand" or drops:

- `{"type":"tool_progress","tool_use_id":"...","tool_name":"..."}` (top-level type)
- `system/permission_check_status` (`tool_use_id`, `status: checking|done`)
- `system/task_started` (`task_id`, `tool_use_id`, `description`, `subagent_type`, `is_backgrounded`, `task_type:"local_agent"`, `prompt`)
- `system/task_progress` (`task_id`, `tool_use_id`, `description`, `usage{total_tokens,tool_uses,duration_ms}`, `last_tool_name`)
- `system/task_updated` (`task_id`, `patch{status:"completed", end_time}`)
- `system/task_notification` (`task_id`, `tool_use_id`, `status`, `summary`, `usage`)
- `system/background_tasks_changed` (`tasks:[{task_id, task_type:"local_bash", description, start_time}]`; the whole current list every time)
- `system/task_summary` (`detail: "Writing test.txt"`, later `detail: null`)
- `system/post_turn_summary`, `system/bridge_state`, `command_lifecycle`

The documentation states no idle end for a local session or for Remote Control; the chat's own rule stays (ended after 12 hours with no page attached and no line from the CLI, `chat-limits.ts`). Every CLI line already counts as activity (`chat-manager.ts onLine`), so a turn driven from the phone keeps the chat alive.

## Assumptions

1. Decided by the operator: both parts are one unit; the idle rule stays at 12 hours with no special case for Remote Control.
2. Switching Remote Control on while no chat process exists stores the wish and connects when the next message starts the process. Starting a process without a message is not part of this unit (a process without a turn sits in `starting` until its first start line).
3. A chat with Remote Control on is still a resting chat for the limit of concurrent chats: it can be ended to make room.
4. Where a permission question appears when the turn was started from the phone is not measured (the operator's settings decided the one tool call in the probe by themselves). The chat keeps answering every `can_use_tool` request it receives, as today.
5. The wish per task lives in the server's memory. After a server restart the Settings default decides again.

## Acceptance Criteria

1. Given a task shown as chat, when the info panel is open, then its Environment section shows a row "Remote Control" with the state and one control to switch it on or off, in every place the info panel is shown.
2. Given a chat with a running Claude process, when the user switches Remote Control on, then the row shows that it is connecting and then that it is connected, with a link that opens the session on claude.ai, and the task stays a chat.
3. Given a chat without a running Claude process, when the user switches Remote Control on, then the row says that it connects with the next message, and the next message connects it.
4. Given a chat connected to Remote Control, when a message is sent to the session from the Claude app, then the chat shows that message as a user message marked as sent from another device, followed by Claude's reply, without a reload.
5. Given a chat connected to Remote Control, when the user switches it off or the chat process ends, then the row shows it as off and no link.
6. Given Claude Code refuses Remote Control (not signed in with a Claude subscription, switched off by the organisation), when the user switches it on, then the row says that it failed, with the reason Claude Code gave, and the chat keeps working.
7. Given the setting "Remote Control for every chat" switched on, when a chat process starts, then Remote Control is switched on for it without any further action; the setting is off by default.
8. Given a turn in which Claude starts an agent, when the agent is running, then the chat shows a line with an agent symbol that names the agent and what it is doing, and updates it while the agent works.
9. Given an agent that has finished, when the user opens its step in the chat, then the step shows what the agent returned, as formatted text, and whether it failed.
10. Given a shell that keeps running in the background, when the turn has ended, then the chat still shows that the shell is running, with its description, until it ends.
11. Given a running turn, when Claude Code reports what it is doing, then the working line shows that text instead of the fixed "Claude is working...".
12. Given a running chat, when Claude Code prints one of its known status lines, then no warning appears in the chat; a line of a kind the chat does not know is noted once per kind as one quiet line.
13. Given Terminal selected in Settings or a task switched to the terminal, when the task page is open, then there is no "Remote Control" row and nothing else differs from today.

## Engineering criteria

- **E-1 Wire format stays in one file.** `chat-protocol.ts` gains: `encodeRemoteControl(requestId, enabled)`; events `remote_state` (from `system/bridge_state`), `remote_command` (from `command_lifecycle`: `uuid`, `state`), `task` (from the four `task_*` subtypes, normalised), `background_tasks` (from `background_tasks_changed`), `activity` (from `task_summary`: text or null); `uuid` on `user_replay`. `tool_progress`, `permission_check_status`, `post_turn_summary` become `ignored`. The file is at 242 lines: the task and remote parsing go to a new sibling (`chat-protocol-status.ts`) that only `chat-protocol.ts` imports. Every field read is type-checked and clipped (`description`, `summary`, `detail` to the existing notice/text limits); nothing is trusted because it came from the CLI.
- **E-2 Model (mirrored in the client, mirror test updated).** `tool` items gain optional `task: { taskId, type: "agent" | "shell" | "other", description, subagentType?, background?, status: "running" | "completed" | "failed" | "stopped", lastTool?, toolUses?, totalTokens?, durationMs?, summary? }`. `user` items gain optional `remote: true`. `ChatMeta` gains `background: { taskId, type, description }[]` (at most 20), `activity: string | null`, and `remote: { state: "off" | "waiting" | "connecting" | "connected" | "failed"; url: string | null; detail?: string }`.
- **E-3 Linking.** `task_started` carries `tool_use_id`: the reducer patches that tool item and remembers `taskId -> toolUseId` for `task_updated`, which carries only the task id. A task line for an unknown tool item changes nothing. `task_notification.summary` is stored as `task.summary`; the tool's own result stays the tool result. When the session ends, every `running` task becomes `stopped` and `background` is emptied. A turn's end does not touch task status (a background task outlives its turn); `activity` is cleared at turn end.
- **E-4 Remote user messages.** A `user` line whose `uuid` was announced by a `command_lifecycle` line becomes a user item with `remote: true` and never goes to the confirmation ledger (`chat-confirm.ts`), so it cannot confirm a queued local message. The announced set is bounded (64) and cleared at session end.
- **E-5 Remote Control state machine (server, one place: `chat-remote.ts`).** Per entry: `wish: boolean | null` (null = follow the setting). Effective wish = `wish ?? setting`. After a spawn (after the command-list request) an effective wish writes the control request and sets `connecting`. The response: success with a `session_url` that parses as `https:` with host exactly `claude.ai` gives the url; success without one keeps `connecting` until `bridge_state`; an error gives `failed` with the clipped error text. `bridge_state` `connected` gives `connected`; `ready` keeps `connecting`; any other value is ignored. Process exit: `waiting` when the effective wish is on, else `off`; the url is dropped. Switching off with a process writes `enabled:false` and sets `off` at once. A response for a superseded request (on, then off before the answer) is ignored: only the latest request id counts.
- **E-6 Route.** `GET /api/chat/:taskId/remote` returns `{ state, url, detail?, canSwitch }`; `POST` with `{ enabled: boolean }` sets the wish and returns the same shape. Both sit behind the existing `/api/chat/*` guard (setting says chat, origin checks) and refuse like the socket does (`task_not_found` 404; `task_view_terminal`, closed, assistant and Codex tasks 409). The POST never starts a process (assumption 2) and never writes a settings file.
- **E-7 Setting.** `chatRemoteControl?: boolean` in the settings type (both packages), validated as a boolean in `routes/settings.ts`, read fresh at each spawn through `ChatDeps`. Changing it does not touch running chats.
- **E-8 Unknown lines.** `noteUnknown` adds at most one notice per distinct reason per session, level `info`, without the line's content: "Claude Code sent a status line this version does not know (<reason>)." The counter in the meta still counts every line.
- **E-9 Client, activity.** `chatToolSummary.ts` knows `Agent` beside `Task` and prefers `task.description`. A step with a `task` shows the agent symbol, the last tool and the step count while running, and when opened the returned text through the chat's own safe markdown renderer (`ChatText`), plus `task.summary` when it differs. A new `ChatRunning` strip between feed and message field lists running agents (from items) and background tasks (from the meta), each with a symbol (`Bot`, `SquareTerminal`), `role="status"`, no timer. It is in the DOM only while something runs. The working line shows `meta.activity` when set. Motion: the existing pulse class only; under reduced motion everything is static and complete.
- **E-10 Client, Remote Control.** `RemoteControlRow` in the info panel's Environment section under `ViewRow`, same `.env-row` / `.env-pill-btn` styles, test ids `env-remote`, `env-remote-state`, `env-remote-switch`, `env-remote-link`, `env-remote-problem`. It reads a hook `useChatRemote(taskId)` in `client/src/hooks/` (React Query: GET every 3 s while the row is mounted and the document is visible, POST then refetch) and imports nothing from `components/chat/`. The link has `target="_blank" rel="noopener noreferrer"` and is rendered only for a url the client checks again with the same host rule. Hidden when the view is not chat. Remote user bubbles carry a small label "from another device".
- **E-11 Setting row.** One toggle "Remote Control for every chat" in `TaskViewSettingRows.tsx` under the chat/terminal choice, visible only when chat is selected, with one line of help that says the session becomes reachable from the Claude app.
- **E-12 Unchanged.** Terminal mode; the process limit and idle rule; the permission modes offered (a `bypassPermissions` report still ends the session, also when it was set from the phone); history loading; no new dependency; no file under `~/.claude` is written.
- **E-13 Tests.** Server unit: every new line shape from fixtures (sanitised copies of the lines above in `server/src/chat/fixtures/`), malformed variants of each, the linking map, session end, the remote state machine incl. superseded answers, url host rule (`claude.ai.evil.example`, `http:`, userinfo, not a string), the remote user message with a queued local message present, the route's refusals, the setting's validation, one notice per unknown kind, and that a CLI line resets the idle clock. The stand-in CLI (`fixtures/fake-claude.mjs`) learns `remote_control` and three prompts: one that plays an agent task, one that leaves a background shell, one that emits a remote message. Live contract (`chat-cli-contract.live.test.ts`, local only): `remote_control` on answers success with a `claude.ai` session url and off answers success; a stdin message produces no `command_lifecycle`. Client unit: the row's five states, the strip, the step, the label, the toggle. Browser flows against the stand-in: switch on, connected with link, remote message appears, switch off; agent strip appears and the opened step shows the returned text; desktop and 390 px.
- **E-14 Docs.** `architecture.md` Architecture Updates (the route, the control message, the state machine); `regression_guards.md` under rule 1's chat detail: Remote Control is switched only through `chat-remote.ts`. CLAUDE.md is not changed.

## Spec Impact

- **Classification:** add
- **ADD:** thirteen acceptance criteria under FR-01.86
- **MODIFY:** none (the criterion "a line the server does not understand is kept as a short diagnostic note" stays true; E-8 makes the note quieter)
- **REMOVE:** none

## Out of Scope

- Starting a chat process without a message so that a resting task is reachable from the phone at once.
- Opening a tool call's result in a panel on the right (the Mission tab's agents window); the result opens inline.
- The agent's own transcript inside the chat.
- Microphone removal, sizes, model names, links, image previews after reload, further slash commands (unit 2); older messages (unit 3); the 16 failing browser tests on main.
- Task details for conversations loaded from the session file after a restart (they show as ordinary steps with their result).

## Design Notes

Colours and type come from `chat-tokens.css`; the strip and the label use the muted activity colour, the link uses `--chat-link`. No new tokens. Touch targets 44 px at phone width for the switch and the link.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| Claude CLI stdout | `chat-protocol.ts parseCliLine` | JSON lines (new subtypes) |
| `chat-protocol.ts encodeRemoteControl` | Claude CLI stdin | JSON line |
| `chat-session.ts` frames | `client chatReducer.ts` | WebSocket JSON (meta and item fields added) |
| `routes/settings.ts` | settings file, `chat-wiring.ts` | JSON (`chatRemoteControl`) |
| `chat/routes.ts` remote route | `useChatRemote` | HTTP JSON |

## Confidence Calibration

- **Boundaries touched:** see above.
- **Empirical probes run:** to be filled before F0.
- **Test Completeness Ledger:** to be filled before F0.
- **Confidence-pattern check:** to be filled before F0.
