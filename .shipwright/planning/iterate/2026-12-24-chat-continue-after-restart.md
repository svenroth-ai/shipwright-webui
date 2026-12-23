# Chat: a turn continues by itself after a restart, no notice for a newer Claude Code

- **Run:** iterate-2026-12-24-chat-continue-after-restart
- **Type:** change, medium
- **Spec impact:** MODIFY two criteria, ADD two (FR-01.86)
- **Split on 24 December 2026:** the interim text ("Müsste eine normale claude antwort sein") is delivered on its own as iterate-2026-12-24-chat-interim-text, because it needs no changed criterion. The two changed criteria here wait for the operator's typed confirmation; auto mode refused to record them from his earlier sentences.
- **Ordered by the operator on 23 and 24 December 2026:** "Er soll selber fortsetzen" (a turn that a deployment interrupted), "Müsste eine normale claude antwort sein" (interim text that is missing on the desktop), "und diese info kann auch weg" (the notice "Claude Code 2.1.357 is newer than the version this chat was tested with").

## Why
1. **A deployment ends the running turn.** When the Command Center stops, it ends its Claude processes. After the start, a chat with Remote Control on gets its process back, but without a message, so it rests; a chat with Remote Control off does not come back at all. A running command is cut off and nothing continues. The operator deploys several times a day and loses running work each time.
2. **The notice about a newer Claude Code carries no information the operator can act on** and appears in every chat after each update of Claude Code.

## What changes
1. **Continue after a restart.**
   - The live record (`server/src/chat/chat-live-record.ts`, one entry per chat with a process) gets one more field: whether a turn of the chat was running. It is set when a turn starts and cleared when the turn ends, when the user stops it, and when the process ends by itself. It is NOT cleared when the Command Center itself shuts down or is killed. It must be on disk soon after the turn starts (within the record's existing write rhythm; a turn shorter than that is simply not continued).
   - At the start (`chat-restart-reconnect.ts`), a recorded chat whose turn was running is a candidate whatever its Remote Control choice. It passes the same gates as today's reconnect (record readable and not too old, not three own ends in a row, loop guard, no live holder of the session, the wait for a quiet session file, two starts at once, the process limit, never beside a terminal, never a chat that got a process since this start). Then its process starts with the earlier conversation and the server sends ONE fixed message into it through the session's own message path: that the Command Center restarted, that this interrupted the turn and any running command, and that Claude should continue and check the state of anything that was running before repeating it.
   - A chat with Remote Control on and no running turn behaves as today (comes back, rests). A chat with Remote Control off and no running turn stays off as today.
   - In the feed that message is not a user bubble: it shows as one muted line "Continued after a restart of the Command Center." This holds live and after a reload (the rebuild from the session log recognises the fixed text).
   - When a candidate cannot be continued (a gate refused it), nothing is sent; the existing line "This turn was interrupted" tells the reader, and the next message continues as today.
   - A continue is counted like any reconnect round in the loop guard, so a start that takes the server down cannot repeat without end.
2. **No notice for a newer Claude Code.** The line for a newer version is removed. The warning for a version that could not be verified (older or unreadable) stays.

## Criteria
- (MODIFY, was iterate-2026-12-23-chat-remote-reconnect-restart) Given chats with Remote Control on that have an earlier conversation, when the Command Center is restarted, then each of them whose Claude process was running, or had ended by itself since its last start, connects again by itself; one whose turn was not running gets no message and shows as resting; a chat that was stopped, was moved to the terminal, reached the idle limit, made room for another chat, or had Remote Control off does not start, unless its turn was running when the Command Center stopped.
- (ADD) Given a chat whose turn was running when the Command Center stopped, when the Command Center runs again, then the chat continues by itself whatever its Remote Control choice: its Claude process starts with the earlier conversation, Claude is told once that the restart interrupted the turn, and the chat shows a line saying that it continued after a restart instead of a message bubble, also after a reload; a chat whose turn the user had stopped, or whose process had ended by itself, is not continued.
- (ADD) Given a chat whose turn was running when the Command Center stopped and that cannot be started (no place under the process limit, the session is held by another process, the restart guard skipped the round, or its process ended by itself three times in a row), when the Command Center runs again, then nothing is sent to it, the chat shows that its turn was interrupted, and the next message of the user continues it as before.
- (MODIFY, was iterate-2026-12-22-chat-stays-reachable) Given a Claude Code version that is the one the chat was tested with or a newer one, when a chat starts, then it shows nothing about the version.

## Affected boundaries
- The live record file `chat-live-<port>.json` gains one optional field; a record without it reads as "no turn was running" (old files stay valid).
- The Claude process: one more message written by the server (rule 1 is unchanged: no new spawn path, the start goes through the existing start with its gates).
- The session log is read only; the continue text is recognised on rebuild by exact match.
- Client feed: one new row variant for the continue line.

## Mini-plan
See `.shipwright/planning/iterate/2026-12-24-chat-continue-after-restart-miniplan.md`.

## Out of scope
- Keeping a running command alive across a restart (the process is ended with the server; a separate host process was explored earlier and is not part of this).
- Continuing a turn that the Claude process itself lost (its own crash).
- The other chat points of the notes (agent link, shell click, status block height, images): next unit.

## Tests
- Server unit: the turn field is set and cleared on each path (turn start, result, user stop, own exit, server shutdown keeps it); reconnect with a running turn sends exactly one message for Remote Control on and off; without a running turn today's behaviour is unchanged; every gate refuses without sending; loop guard counts it; an old record without the field; rebuild maps the fixed text to the line.
- Client unit: the continue line renders instead of a bubble; no notice for a newer version.
- Browser: with the fake Claude, start a turn that does not end, restart the isolated stack's server, and see the chat continue by itself with the line; a chat whose turn had ended stays resting.

## Confidence Calibration
- **Boundaries touched:** to fill after the build.
- **Empirical probes run:** to fill after the build (a real Claude Code process: kill the server mid-turn, start it, see the turn continue; what the CLI does with the unanswered tool call on resume).
- **Test Completeness Ledger:** to fill after the build.
- **Confidence-pattern check:** to fill after the build.
