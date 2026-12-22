# Iterate: a chat stays reachable (FR-01.86)

Run: `iterate-2026-12-22-chat-stays-reachable` · Type: change · Complexity: medium · Risk: starts Claude processes without a user act (rule 1, DO-NOT #5)

## Why

The operator works from the phone through Remote Control. On 22 December 2026 he restarted the Command Center to deploy; every chat process ended with the server and no chat came back by itself, so the phone lost all sessions until he wrote a message at the computer. The server log held no line about when or why a chat process ended, so the cause could only be reconstructed from process start times. A chat without an open browser tab also ends after 12 hours without activity, which is too short for work that is carried on from the phone the next day. And a chat on a Claude Code version newer than the tested one starts with a yellow warning that reads as "too old".

## Operator decisions (22 December 2026)

- D-1 After a restart of the Command Center, the chats that were running before it and had Remote Control on connect again by themselves. ("1. Ja")
- D-2 A chat stays open at least 24 hours.
- D-3 The version notice for a newer Claude Code is a problem to fix.

D-1 narrows the alternative that unit 3a rejected ("start a process at server start for every chat that had Remote Control on"): only chats whose process was alive when the server went down come back, never a chat that had ended before.

## Requirements

- R-1 **Record of running chats.** The server keeps a durable record of the chats that have a running Claude process: task id and whether Remote Control is wanted for it (the chat's own choice if it made one, else the setting). It is written when a process has started, when the wish changes, and removed when the server itself ends the process or sees it end (stopped by the user, idle limit, made room, handover to the terminal, process exit, spawn failure). It is NOT removed when the server shuts down or is killed: what is left in the record at start is exactly what ran when the server went away. The record lives in the Command Center's own data folder (never in a project, never in Claude's files), is written atomically under the store's lock rules (DO-NOT #6), and a missing, unreadable or foreign-shaped record reads as empty.
- R-2 **Reconnect at start.** After the server has started, each recorded chat whose wish is on is started again without a message, through the same path as "Connect now" of unit 3a (`startForRemote`: `--resume`, needs an earlier conversation, same gates, never stops another chat, never beside a terminal, refuses when the task view is not chat or the task is gone). At most two starts run at once and the rest follow. A recorded chat whose wish is off is not started and its entry is dropped. A chat that cannot be started is dropped from the record and the reason is logged; nothing is retried in a loop.
- R-3 **The chat's own choice survives.** The choice a chat made for Remote Control (on or off against the setting) is read back from the record for the chats that come back. For a chat that does not come back the known limit of unit 2 stays (the choice is lost).
- R-4 **Reconnect is not use.** A chat that came back this way counts as resting: its status is idle, no user message is added, no turn runs, and the activity clock of the idle limit starts at the moment it came back.
- R-5 **Idle limit 24 hours.** The default idle limit of a chat without a viewer is 24 hours. `SHIPWRIGHT_CHAT_IDLE_TIMEOUT_MS` keeps overriding it.
- R-6 **Lifecycle log.** The server log gets one line when a chat process starts (task id, whether by a message, by Remote Control or by the reconnect at start) and one when it ends (task id, reason from the existing end reasons, exit code or signal when the process ended by itself). Never the Remote Control address, never message text, never a path outside the task id.
- R-7 **Version notice.** `CHAT_VERIFIED_CLI` is 2.1.355 (live contract test of 22 December 2026: both chat files green). A version newer than the verified one starts with a quiet informational line "Claude Code <version> is newer than the version this chat was tested with (<verified>)." instead of a warning; a version that differs otherwise keeps the warning; below `CHAT_MIN_CLI` chat still refuses.
- R-8 **Docs.** Regression guard notes for rule 1 and DO-NOT #5 in `regression_guards.md` name this third start without a message and its bound (only chats alive at shutdown, wish on, two at a time); architecture update; the Settings help text of "Remote Control for every chat" says that chats that were running come back after a restart.

## Out of scope

- Reconnecting chats without Remote Control. They keep starting with the next message.
- Keeping a Claude process alive across a server restart (PTY-host style).
- The red live test of the assistants' answer route on 2.1.355 (`answer-route.live.test.ts`, timeout waiting for the picker): noted for its own look.
- The reconnect race after "Stop chat session" (unit 3b).

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.86, new criteria only (see `ac.json`); no existing criterion changes.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| chat manager on process start, wish change, end | server start (reconnect) | JSON record in the Command Center data folder |

Round-trip test required: write, restart the reader, read back; torn or foreign file reads as empty.

## Verification

Server vitest for record, reconnect, idle limit, log lines, version verdict. Browser test on the stand-in CLI: a chat with Remote Control on and a running process, server restarted, the chat shows as connected again without a message; one with Remote Control off does not come back. F0.5 runner: `npm.cmd --prefix client run test:e2e:chromium -- <chat specs>`.

## Risks

- A session that the user resumed in his own terminal during the restart is not visible to the gates (same accepted risk as "Connect now").
- Up to the process limit of chats start after a restart, each running the user's hooks; bounded by two at a time and by "alive at shutdown".
- A crash loop of the server would restart the same chats on every start; the record entry of a chat that fails to start is dropped.
