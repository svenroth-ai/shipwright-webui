# Architecture Brief: terminal sessions that survive a server restart

## The problem

The Command Center server owns every embedded terminal (pseudo terminals started by the server process). Each
server update or restart therefore ends all running Claude sessions, including a turn in progress. The operator
updates often, so work is lost or interrupted several times a week. Developers on the dev restart script lose
them on every restart.

## What already exists here

- `PtyManager` (server) creates ptys through an injected `PtySpawnFn` and keeps all session state in memory.
- A headless xterm mirror plus snapshot store restores the visible screen on every browser attach.
- A scrollback log per task on disk; a redraw nudge after snapshot restore.
- The server runs on Windows and macOS; on Windows the dev restart script kills the whole process tree.

## What would newly, permanently exist

A small separate process that owns the ptys and outlives the server, started on demand, reachable on a local
endpoint for the current user only, exiting when it holds no session and no server is connected. It runs from its
own copy of the native terminal library. The server talks to it through the existing spawn function and, in a
second step, re-attaches to its live sessions after a restart. The project must keep this process, its wire
protocol and its version compatibility correct from now on.

## Options on the table

- **A:** A project-owned host process as described above, behind an opt-in switch with in-process fallback.
- **B:** Wrap each shell in an existing detachable-session tool (tmux, dtach, abduco) and attach to it.
- **C:** Keep ptys in the server, make restarts rarer (batch updates, update only when idle).
- **D:** Do nothing; accept session loss on restart.

## Constraints that are not negotiable

The server must never start or resume Claude on its own (architecture rules 1, 5, 17). Windows must work; macOS
must work on the same code path eventually. An update of the server install folder must not fail because a
native library is locked by a running host.
