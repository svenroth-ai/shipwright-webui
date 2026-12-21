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

1. Given a task shown as chat, when the info panel is open, then the row "Remote Control" of its Environment section shows the state and one control to switch it on or off, in every place the info panel is shown.
2. Given a chat with a running Claude process, when the user switches Remote Control on, then the row shows that it is connecting and then that it is connected, with a link that opens the session on claude.ai, and the task stays a chat.
3. Given a chat without a running Claude process, when the user switches Remote Control on, then the row says that it connects with the next message, and the next message connects it.
4. Given a chat connected to Remote Control, when a message is sent to the session from the Claude app, then the chat shows that message as a user message marked as sent from another device, followed by Claude's reply, without a reload.
5. Given a chat connected to Remote Control, when the user switches it off, then the row shows it as off and no link; and when the chat process ends while Remote Control is still wanted, then the row says that it connects with the next message and shows no link.
6. Given Claude Code refuses Remote Control (not signed in with a Claude subscription, switched off by the organisation), when the user switches it on, then the row says that it failed, with the reason Claude Code gave, and the chat keeps working.
7. Given the setting "Remote Control for every chat" switched on, when a chat process starts, then Remote Control is switched on for it without any further action; the setting is off by default.
8. Given a turn in which Claude starts an agent, when the agent is running, then the chat shows a line with an agent symbol that names the agent and what it is doing, and updates it while the agent works.
9. Given an agent that has finished, when the user opens its step in the chat, then the step shows what the agent returned, as formatted text, and whether it failed.
10. Given a shell that keeps running in the background, when the turn has ended, then the chat still shows that the shell is running, with its description, until it ends.
11. Given a running turn, when Claude Code reports what it is doing, then the working line shows that text instead of the fixed "Claude is working...".
12. Given a running chat, when Claude Code prints one of its known status lines, then no warning appears in the chat; a line of a kind the chat does not know is noted once per kind as one quiet line.
13. Given Terminal selected in Settings or a task switched to the terminal, when the task page is open, then the row "Remote Control" shows On, Off or Unknown as today, without a control, and nothing else differs from today.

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

## Engineering criteria, revised after the four plan reviews (these override E-1 to E-14 where they differ)

- **R-1 The row replaces, it does not add.** The info panel already has a read-only row "Remote Control" (`MissionInfoPanel.tsx`, test id `env-remote-control`, fed by session-info). For a task shown as chat, `RemoteControlRow` renders in its place; for a terminal task the existing pill stays untouched. The row keeps the container id `env-remote-control`; the new inner ids are `env-rc-state`, `env-rc-switch`, `env-rc-link`, `env-rc-problem` (E-10's `env-remote-*` names are dropped: `env-remote-pill` and `env-remote-unknown` exist already). The panel's header comment ("No timer") is amended.
- **R-2 One home for the state.** `remote` is NOT added to `ChatMeta` (E-2 is reduced by that field). `chat-remote.ts` owns wish, request id, epoch, state, url and detail in a store keyed by task id, independent of the chat manager's entries (an entry is discarded when it has no process and no listener, which is exactly the case of assumption 2). The route is the only reader for the row. `GET` and `POST` never create an entry and never read a file; unit test: a GET for a task without an entry creates none.
- **R-3 Data flow, one direction.** `chat-manager.ts onLine` hands `remote_state` events and control responses whose request id starts with `rc-` to `chat-remote.ts` and does not feed them to the reducer; the manager calls it after a spawn and on exit. The reducer never sees Remote Control. The store drops a task's wish and state when its chat is ended for a reason that takes the task away from the chat (`task_closed`, `view_switched`, `task_taken`) and for every task when the chat setting is switched off; in those cases the process is ended by the existing code, which ends the bridge with it (unit test: after each of these ends the store reports `off` and no url).
- **R-4 Late and foreign bridge lines.** A `bridge_state` line is applied only when a process exists, the effective wish is on and the state is `connecting` or `connected`; when both the accepted response and the line carry a `bridge_epoch` and they differ, the line is ignored. `connected` sets `connected`; any other value while `connected` sets `connecting` (and restarts the wait of R-5). After a switch-off no line can bring `connected` back (unit test: on, off, late `connected`; on, off, on with a late line of the first attempt). A rejected switch-off sets `failed` with the CLI's text.
- **R-5 No endless connecting.** 30 seconds after a request without `connected`, the state becomes `failed` with "Claude Code did not answer." Evaluated with the injected clock when the state is read and on the reaper's sweep; no timer per task. A switch-on from `failed` writes a new request; a switch-on while `connecting` or `connected` writes nothing.
- **R-6 The link.** `new URL(raw)`; protocol `https:`, `host` exactly `claude.ai` (host, so a port is refused), empty username and password; the stored value is `url.href`. The url never goes into a notice, a diagnostic or a log line. The POST body is read with a size cap and `enabled` must be a boolean, else 400.
- **R-7 A remote turn confirms nothing local.** A user line is remote when its uuid was announced AND its text does not match a local message that still waits for confirmation (then the ledger path is taken, so a CLI that one day announces stdin messages too cannot break local sending). A remote user line marks the turn as remote until its result: the result does not call the ledger's turn end, so a local message sent while the chat was idle is not confirmed by the phone's turn. The announced set holds 64 ids, oldest dropped first, and an id leaves it on `completed`. Tests: remote turn with a queued local message; with a local message sent while idle and the remote turn ending first; overflow.
- **R-8 Requests of a remote turn are marked.** Permission, question and plan items raised while the turn is remote carry `remote: true`, and their card shows the same label as the bubble, so nobody approves a tool call without seeing that the instruction came from another device.
- **R-9 A phone turn is work.** The start line of a turn the chat did not start sets the status to running as for a local turn (it does today; unit tests pin that the limit of concurrent chats and the taken-check leave such a chat alone, and that the turn's result returns it to idle).
- **R-10 Task links outlive the turn.** The `taskId -> toolUseId` map is not part of the reducer's per-turn reset; it is cleared at session end and revive and holds 64 entries, oldest dropped first. Test: `task_started`, `result`, then `task_notification` still patches the tool item.
- **R-11 The strip has one source per kind.** Agents come from tool items whose task is an agent and running; shells and anything else come from `meta.background`, with agent-type entries left out; entries are unique by task id. Status mapping: `completed`, `failed`, then `killed`, `stopped`, `cancelled` as `stopped`, anything else as `running`. Test: a shell that survives the turn and then leaves the list.
- **R-12 What an agent returned is not cut short.** `task.summary` is clipped to the tool-result limit and counted in the session's size budget like a tool result.
- **R-13 Unknown requests stay loud.** E-8 applies to status lines. An unknown `control_request` subtype keeps its warning and names the subtype: the CLI waits for an answer there.
- **R-14 Where the code goes.** `chat-session.ts` (297 lines) delegates activity text, background list and the per-kind notice set to a new `chat-session-status.ts`; `chat-manager.ts` (293 lines) only gains call sites, and the route talks to `chat-remote.ts` directly (injected into the routes), not through new manager methods. `ChatRunning` is mounted in `ChatFeed.tsx`. The setting is read in `start()` in the same awaited read as `taskView`, never in the synchronous `launch()`.
- **R-15 Polling.** `useChatRemote` takes the panel's `active` flag; it polls only while active and the document is visible: every 3 s in `connecting` and `waiting`, every 15 s otherwise; 404 and 409 are not retried.
- **R-16 Build order.** The activity half (steps 1 to 3 and 7 of the mini-plan, without Remote Control) is built, tested and committed first; Remote Control follows as its own commit.

## Assumptions added by the reviews

6. The CLI runs one turn at a time (a phone message is announced as queued, then started); the chat writes local messages to stdin at once and leaves the ordering to the CLI, as today. Not probed with a phone turn overlapping a local one.
7. Running background work does not make a chat "working" for the limit of concurrent chats (unchanged; `chat-room.ts`).

## Internal Plan Review (opus-plan-reviewer, approve with changes)

- **Ran:** yes. Sixteen findings, nine marked as must change. Accepted: P-1 (R-1), P-2 (R-2), P-3 (R-7), P-4 (R-4), P-5 (R-5), P-6 (criterion 5 reworded), P-7 (R-10), P-8 (R-3), P-9 (R-14), P-10 (R-13), P-11 (R-11), P-12 (R-12), P-13 (R-6), P-14 (R-5, R-14), P-15 (R-15), P-16 (assumption 7).
- **Summary:** sound structure; the plan missed the existing row, tied the wish to a short-lived entry, and left late bridge lines and the remote turn's result able to flip state.

## Internal Architecture Review (architecture-internal-reviewer, build smaller)

- **Ran:** yes. Preferred option A without the duplicate state channel. Accepted: A-1 (R-2), A-2 (R-9), A-3 (R-5; a version check is not added, the timeout covers a silent CLI), A-4 (R-8; the setting stays, off by default, decided by the operator), A-5 (R-7), A-6 (R-16), A-7 (options C and D rejected).

## Architecture Review

- **Verdicts:** glm=revise, openai=approve.
- **openai:** option A; no findings.
- **glm:** drop the polled GET and carry the state on the socket's meta. **Reconciliation:** the duplicate is removed the other way round (R-2): the state leaves the meta and stays on the route, because the info panel is shown where no chat socket is open and must not import the chat components. The internal architecture review reached the same shape.

## External Plan Review (glm no verdict line, openai revise)

- Late `bridge_state` after a switch-off: R-4. No exit from connecting and the contradiction between criterion 5 and E-5: R-5, criterion 5. Remote turn against the local queue: R-7, assumption 6. Bridge when the task leaves the chat: R-3. Shell listed twice: R-11. State on two transports: R-2. Overflow of the announced set: R-7. Permission during a phone turn: R-8; the measurement itself needs a phone and is listed under the open points for the operator.

## Code Review Round 1 (code-reviewer, reject; fixed in 3425ad2d0)

- **R-17 (C-1, overrides R-4's last sentence and R-5 where they differ).** A failure after which the session may still be reachable is told apart from one where nothing started. The row's data carries `mayBeLive`: true for `failed` after a refused switch-off and for `failed` by the 30-second wait of an on-request that is still the current one. Then the row says that Remote Control may still be on, with the reason, and offers "Switch off". After that wait, a late answer and a late `connected` line of the current request are accepted and lead to `connected` with the link; those of a superseded request stay ignored.
- **C-2:** the wish in effect is frozen when the process starts and changed only by the switch; a later change of the setting does not touch a running chat (E-7). **C-3:** the strip is a status region around a plain list, the changing progress text is kept out of the announcement. **C-4:** the POST refuses a missing Content-Length with 411. **C-5:** the activity text is cleared when a turn starts and ignored while the chat is idle. **C-6:** a stopped agent is labelled "stopped" and carries no success mark.

## Code Review Round 2 and External Code Review (fixed in b30d44941)

- **Code review round 2 (code-reviewer, pass at ff82edc7e):** the six findings of round 1 confirmed fixed; one cosmetic note (the "stopped" label had no style), fixed.
- **External code review (glm revise, openai revise), on the source diff without tests.** Accepted: **R-18** a `connected` line that arrives before the answer of the current on-request is held and applied only when the answer comes and the epochs do not differ, so a late line of an earlier attempt cannot show a new attempt as connected; **R-19** the POST repeats its task checks after the body is read; **R-20** a tool call whose agent is still running is not marked as failed when its turn ends, and the step and the strip take failed, stopped and completed from the task. Also: the step's status attribute for a stopped agent.
- **Not accepted, with reason:** "a turn start clears the announced messages and the task links" (glm, high): the status setter does not call the session-end clean-up, which runs only at end and revive (`chat-session.ts`), and the browser flow with a phone message proves the label. "No tests, no docs" (both): the diff handed to the external reviewers left out tests and fixtures to stay within the size limit. "An activity text right before the start line is dropped" (glm): in the captured sessions the text follows the start line; kept as a known limit. "Switch on after a refused switch-off loses the link" (glm): the row offers only "Switch off" in that state.

## Code Review Round 3 and Doubt Review (round 3 is the last fix round)

- **Code review round 3 (code-reviewer, pass at 33aaad854):** one low note (C3-1): at session end a tool item stays `running` although its task is set to stopped. Covered by D-6.
- **Doubt review (doubt-reviewer, reject at 33aaad854, advisory).** Accepted:
  - **R-21 (D-1, overrides R-7's text fallback).** Only an announced message id decides that a user line came from another device; the text is not consulted. A phone message with the same text as a waiting local message no longer confirms the local one and no longer loses its label.
  - **R-22 (D-2).** A switch-off waits at most 30 seconds for its answer, like a switch-on. Without an answer, or when the request cannot be written, the row shows `failed` with `mayBeLive` and "Claude Code did not confirm switching off."; a late success sets `off`.
  - **R-23 (D-3).** A diagnostic for a `bridge_state` line or for an answer to a Remote Control request carries no sample of the line, and every web address in a failure text is replaced by `[address]` before it is stored. The session address cannot reach a notice.
  - **R-24 (D-4, overrides R-3's "drops the wish").** When a task leaves the chat (closed, view switched, taken over) the state and the address go, and an explicit switch-off of this task is kept; switching the whole chat setting away still deletes everything.
  - **R-25 (D-5).** An unknown final word in a task's closing line counts as stopped. **D-6:** a tool item whose task is stopped at session end is settled in the same step.
- **Held against the doubt (no change):** five further claims were examined and not confirmed by the reviewer.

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

- **Boundaries touched:** see Affected Boundaries above.
- **Empirical probes run:** (1) live session against CLI 2.1.353 with the operator at the phone on 21 December 2026: the headless process accepts `remote_control`, returns the session address, and a message sent from the Claude app arrives announced by `command_lifecycle` and replayed as a user line; a message written to stdin is not announced. (2) the live contract file against the installed CLI after the last fix round: 15 passed (run by the builder, not in CI). (3) official full run in WSL on the tree after the last source change: server 8192 passed and 54 skipped, client 7027 passed, 0 failed; an earlier run on the same day was red on one style guard (this unit's rules sat below the Mission section of the chat stylesheet), fixed by moving them. (4) browser flows on the isolated stack: 66 passed, 3 skipped, 0 failed (the two new flow files plus every chat flow and the no-chat-panel guard).
- **Test Completeness Ledger:** 19 behaviors, 18 tested and 1 untestable (`requires-external-nondeterministic-service`: the live CLI contract, run by hand, result above); all 13 acceptance criteria covered; one `integration` behavior (route, remote state, engine, socket, page and stand-in CLI in a real browser). Machine-readable in the run's test results entry.
- **Confidence-pattern check:** depth: each review stage found something after the suite was green (code review round 1: a failure shown without a way to switch off; external review: a stale `connected` line; adversarial review: three medium doubts), and the confirming rounds found nothing above low. Breadth: every state of the row is unit-tested; connected, waiting, refused switch-off, the device label, the shell strip and the agent's result are in browser flows on desktop and phone. Not proven: the real CLI inside a browser flow (stand-in there), a permission question for a turn started from the phone, Safari and Firefox, a physical phone. Two low doubts stand: for up to 30 seconds after Switch off the row shows Off before Claude Code confirmed it; a CLI line that is not JSON and the end of its error output still reach a notice unfiltered.
