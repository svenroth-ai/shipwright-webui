# One task, one view: the switch between chat and terminal is stored on the task and enforced where a shell is created

Run-ID: iterate-2026-12-20-chat-terminal-handover · FR-01.86 · Spec: `.shipwright/planning/iterate/2026-12-20-chat-terminal-handover.md`

## Context

With Settings on Chat, a task opens as a chat. Some work still needs the terminal: a launch the chat cannot reproduce, a folder Claude does not trust, or simply the operator's choice. A chat child and a Claude in the task's terminal must never run on the same session at once, because both would write the same session file. Until now the only way to the terminal for one task was a switch that lived in the browser tab.

## Decision

1. A task carries an optional stored field `view: "terminal"` (absent = follow Settings). Only `server/src/external/task-view/handover.ts` writes it, through `POST /api/external/tasks/:id/view`; the launch route calls the same function.
2. The switch is a server procedure: take the task's place in an in-memory handover set, read the facts, end the other side (chat child or pty), wait for it to be gone within one 10 s bound, then store. A running answer (including a message sent but not yet acknowledged by the CLI) or an existing terminal needs a confirmation. On a timeout nothing stays changed.
3. One server rule replaces every request to browsers not to reconnect: the composed pty create gate refuses to CREATE a shell for a task shown as a chat. Attaching to an existing pty and re-adopting one after a restart are not creations. A refused terminal socket is closed with code 4001 and a reason; the client re-reads the task instead of reconnecting.
4. There is no client-only terminal. "Open in terminal" always goes through the route. The operator's way out when everything fails is Settings = Terminal.
5. A launch the server sends to the terminal for a task shown as a chat first makes it a terminal task (an idle chat is ended, a running answer asks), then patches the launch state; the page follows and types the command once.
6. One rule decides whether a task can run as a chat (`taskCanRunAsChat`, mirrored on the client with a drift test); the chat start check is a superset of it.
7. `settings.json` is written through a temporary file and a rename with the repository's retry budget.

## Alternatives rejected

- **Close terminal sockets and ask tabs not to reconnect** (built first, rounds 1 and 2): every reconnect path was another hole (focus, online, a reconnect in flight, a tab whose setting was frozen).
- **A shortcut that skipped the confirmation for an unused shell** (ledger shortcut, then the `lastInputAt` signal): the signal is set by automatic terminal replies and not by the Launch frame, so it failed in both directions. A pty that exists always asks.
- **Keep the client-only fallback for the launch tie-break**: together with the create rule it left a task with neither a chat nor a shell.
- **Refuse a launch the chat cannot take with "switch to the terminal first"**: one more click without benefit.
- **Options B/C/D of the architecture review** (a process-wide mode switch only; a per-tab view; no stored field): none survives a reload or a second tab.

## Consequences

- The View row in the info panel is the per-task switch; a second tab follows by itself.
- A new creator of ptys must go through the composed gate; a new place that decides "chat or terminal" must use the one function. Meta-tests: `server/src/test/task-view-readers.test.ts`, `task-view-shown-mirror.test.ts`.
- Killing the pty is relied on to end a Claude started inside the shell; proven on Windows and Linux with a real pty, not on macOS.
- Accepted limits (spec R-16, R-19, R-20): `confirm` is not bound to a token; Settings changed by hand or by a second server process do not end live chats; a task claimed by an assistant while its chat is live has no control on the task page until the chat ends (to be closed in unit 4c); a stray temporary settings file is possible after repeated Windows lock failures.
