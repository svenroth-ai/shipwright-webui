# Architecture Brief: chat stays reachable

## The problem

A person switches Remote Control on for a chat so that the task can be continued from the phone. When the Command Center server restarts (an update, a reboot), every chat process ends and the task disappears from the phone until somebody sends a new message at the computer. The person is away from the computer exactly then, so the task is unreachable for hours. Nothing in the server log says when or why a chat process ended.

## What already exists here

- One headless Claude process per chat task, started on a message or on "Connect now" (a start without a message), ended on stop, on idle, to make room, or with the server.
- A Remote Control wish per chat: a global setting plus a per-chat override that is held in memory only and is lost at a restart.
- Gates in front of a start without a message: earlier conversation needed, no start while the session file was written a moment ago, a limit on processes at once.
- An idle reaper that ends a process nobody listens to after a time limit.

## What would newly, permanently exist

A small file in the Command Center's own data folder that lists the chats which have a running process, with their Remote Control wish. The server writes it when a process starts, when the wish changes and when a process ends, and reads it once at server start to start those chats again that had Remote Control on. The chat engine keeps it correct; an unreadable file counts as empty.

## Options on the table

- **A:** Record the running chats in a file and start the ones with Remote Control on again at server start.
- **B:** At server start, start every chat whose Remote Control wish is on, without a record.
- **C:** Keep the Claude processes in a separate host process that survives a server restart.
- **D:** Do nothing; the person sends a message after each restart.

## Constraints that are not negotiable

- The server must not resume a session that the person may be running in a terminal of their own.
- Never more processes at once than the existing limit; a reconnect must not end a chat that is in use.
- The Remote Control address and message text never reach a log or a file in the repository.
