# Iterate spec: a chat with Remote Control comes back after a restart also when its process had ended by itself

- **Run:** iterate-2026-12-23-chat-remote-reconnect-restart
- **Type:** change (FR-01.86), complexity medium (raised by hand from `small`: the unit widens the one start of a Claude process that no user act triggers)
- **Spec impact:** MODIFY one criterion of iterate-2026-12-22-chat-stays-reachable, ADD three
- **Operator:** confirmed the changed criterion in chat on 23 December 2026 ("Ja. Mach das.")

## Problem (measured on 23 December 2026)

After the production restart at 08:56 UTC the server logged `chat reconnect at start` with `entries: 0`, although the operator's chat
had Remote Control on and its Claude process had been active until 08:39 UTC. He had to press "Connect now". The entry had left the
record of running chats (`chat-live-<port>.json`) before the server was stopped. Which path removed it cannot be established: the
server log is truncated at every start (`scripts/deploy-swap.mjs`, `scripts/start-server-production.sh`), so the old server's
`chat process ended` line with its reason is gone.

Ruled out by measurement: tests writing the real data folder (they use temporary folders or an ephemeral home), orphaned chat
processes (none alive; the child ends with the server), the process limit (15), the idle limit (24 h), an unreadable record
(it would log `skipped`).

Today's rule (chat-lifecycle.ts, `ended` and `forget`): a record entry goes when the server ends the chat OR when the process ends
by itself (after a 5 s grace). So a chat whose process crashed or exited on its own never reconnects.

## What changes

### A. A process that ended by itself keeps its place (server/src/chat/)

1. `LiveChat` gains `exits: number` (default 0 when absent): how many times in a row this chat's process ended by itself with no
   user message in between.
2. `ChatLifecycle.ended(e, "process_ended", exit)`: after the existing grace, when the chat's effective Remote Control wish is ON,
   the entry is NOT removed. It becomes a resting entry: `pid: null`, `procStart: null`, `exits + 1`, `aliveAt` = now (it is no
   longer in `live`, so later writes do not refresh it and it ages out after the idle limit like every entry). When the wish is
   OFF the entry is removed as today. Every other end (`forget`: stopped, idle_timeout, made_room, task_closed, view_switched,
   task_taken, session_switched, closed, the fatal reasons bypass_detected / chat_cli_incompatible / spawn_failed) removes the
   entry as today. `gone` is not set for a resting entry.
3. A resting entry follows the wish: `wishesChanged()` removes a resting entry whose effective wish is now off (reason
   `remote_off`), and keeps its `wish` field current otherwise.
4. `started()`: a start with cause `message` or `remote` resets `exits` to 0; a start with cause `restart` carries the count over.
   For that the manager tells the lifecycle when a user message was sent to a live process (`userActed(taskId)` resets `exits`
   in the record), so "three in a row" really means: no user message in between.
5. `planReconnect`: an entry with `exits >= MAX_SELF_EXITS` (3) is left out and removed with reason `ended_repeatedly`. All
   existing bounds stay untouched: wish on, per-entry ageing, loop guard, round on disk first, `startForRemote` with every gate,
   no other chat stopped, two at a time, never a session a live process holds. `holder()` already treats `pid: null` as "no
   earlier child to check" after the session-registration check.
6. A resting entry never counts as a running chat anywhere else: `trackRunning` reads `live`, the process limit reads the
   manager's entries.

### B. The record explains itself (server/src/chat/)

7. `LiveState` gains `removals: { taskId: string; reason: string; at: number }[]`, the last 20, oldest dropped first. Every
   removal of an entry writes one: `forget` passes the end reason, `dropCandidate` its code, the lifecycle's own paths
   `process_ended` / `remote_off`. Reasons are from a closed list (the chat end reasons, the reconnect's `REASONS`,
   `record_too_old`, `record_unreadable`, `remote_off`, `ended_repeatedly`, `process_ended`); anything else is stored as `error`.
   No message text, no address, no path.
8. At start, `planReconnect`'s `run` logs one line `chat record removals before this start` with the removals of the previous
   run (task ids, reasons, times), then clears the list. Nothing when the list is empty.
9. `normalize` stays tolerant: a file without the new fields reads as before (`exits` 0, `removals` empty); the schema version
   stays 1 (additive). An older server reading a newer file drops the fields on its next write, which is harmless.

### C. The previous server log survives a start (scripts/)

10. `scripts/deploy-swap.mjs` and `scripts/start-server-production.sh` (and any other script that opens `server-manual.log` for
    truncation) first move the existing log to `server-manual.prev.log` (one generation, replacing an older one), then open the
    new one. A failed move never blocks the start: it is noted in the swap log and the start continues.

## Not in scope

- Restarting a chat process while the server keeps running (a crash at 14:00 is reconnected at the next server start, not at 14:00).
- The disconnect the operator saw at about 10:00 UTC on 23 December 2026 while the process kept running and the server showed
  `connected`: cause on the bridge or app side, open.
- Any change to the gates of `startForRemote`, to the idle limit, or to what "Connect now" does.

## Acceptance criteria

See `iterate-2026-12-23-chat-remote-reconnect-restart/ac.json` (one changed, three added).

## Affected boundaries

- `chat-live-<port>.json` (written whole, locked, temp file and rename; additive fields).
- The server log (`console.log` JSON lines; ids and codes of a closed list only).
- The start scripts (Windows through `deploy-swap.mjs`, POSIX through the `.sh` twin).

## Risks and how they are bound

| Risk | Bound |
|---|---|
| A chat that crashes at every start is started at every server start | `exits >= 3` leaves it out until a user message |
| A resting entry brings back a chat the user ended | every deliberate end still removes the entry; only `process_ended` with the wish on keeps it |
| A resting entry outlives a switched-off Remote Control | `wishesChanged` removes it; `planReconnect` reads the choice again |
| More processes at start than before | same two-at-a-time, same gates, same loop guard, entry ages out after the idle limit |
| Log rotation loses the current log | move, never delete; one generation; failure is non-fatal |

## Test plan

- Unit (vitest, `server/src/chat/`): lifecycle keeps or removes by reason and wish; `exits` counting and reset; wish switched off
  removes a resting entry; `planReconnect` starts a resting entry, leaves out `exits >= 3`, logs and clears removals; record
  `normalize` round trip with and without the new fields; removals capped at 20 and reasons closed.
- Scripts: a node test for the log move in `deploy-swap.mjs` (previous log kept, missing log tolerated, failed move non-fatal).
- Browser (isolated stack, `client/e2e/flows/chat-restart-reconnect.spec.ts`): a chat with Remote Control on whose stand-in
  process exits by itself, then a server restart: it connects again without a message; the same with Remote Control off: it does not.
