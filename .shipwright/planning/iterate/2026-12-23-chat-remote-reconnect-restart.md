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

## Amendments after the plan reviews (binding; they replace the points above where they differ)

Framing: this unit closes one known gap (a process that ended by itself takes the chat off the record for good) and makes the next
case explainable. It is NOT claimed to fix the case of 23 December 2026, whose cause is unknown. `deploy-swap.log` shows no second
swap before 08:56 UTC.

- **P-1 (removal list cut).** Section B is replaced: no `removals` field. Whenever a record entry is actually removed (an entry
  existed), the lifecycle logs one line `chat left the reconnect record` with `taskId` and `reason` (closed list: the chat end
  reasons, the reconnect's `REASONS`, `record_too_old`, `record_unreadable`, `remote_off`, `ended_repeatedly`, `process_ended`;
  anything else `error`). Closing a task that was never on the record logs nothing.
- **P-2 (log generations).** Section C is replaced: only `scripts/deploy-swap.mjs` changes, inside the opening of the server log,
  after the port is free. It keeps three generations (`server-manual.1.log` newest to `.3.log`), in an exported helper that takes
  the paths and an injectable rename. When moving the current log fails for any reason but "not there", the log is opened for
  APPEND instead of truncation (then the existing fallbacks). `start-server-production.sh` and `.ps1` are not touched (they hand
  over to the swap). The Windows autostart's own `server.log` (`scripts/install-windows.ps1`) is out of scope. The comment at the
  swap log cap is corrected.
- **P-3 (what resets the count).** `exits` goes back to 0 on any new user message of the session, typed in the Command Center
  or on the phone (it arrives as a line of the process and becomes a user item with `remote: true`), and on a start with cause
  `message` or `remote` (Connect now is a user act). Hook: where the child's lines are handled (`chat-manager-child.ts`, beside
  `lifecycle.sync`), on a growth of the session's user messages, never on any `user_replay` line as such (tool results and command
  echoes share that kind). `chat-manager.ts` does not grow.
- **P-4 (every self-end keeps the entry, whatever the exit code).** A clean exit is not told apart from a crash: what the CLI's
  exit code is when a session is ended from the app is not measured. Accepted limitation: a chat ended from the app comes back at
  the next start while Remote Control is on, bounded by the count and the idle ageing. A broken pipe (`onFault`) counts as an own end.
- **P-5 (no restart while the server runs).** The lifecycle keeps an in-memory set of tasks that had a process in this server
  life (set in `started`, never cleared). The reconnect at start skips a task in that set at each of its checks (before the wait,
  after the holder check, and in the manager's restart branch), so a queued candidate never restarts a chat that was started and
  ended meanwhile.
- **P-6 (resting is in memory, the wish is only patched).** The set of resting chats is filled by `ended` in this server life,
  never derived from the file. `wishesChanged` patches `wish` on a resting entry and never removes it; the reconnect at start
  drops a wish-off entry with `remote_off` as it does today. So the wish read before the setting is known at boot cannot delete
  or falsify an entry that came from the file.
- **P-7 (running chats first).** The reconnect runs in two passes: entries with a pid first, then resting ones, newest `aliveAt`
  first, and the resting pass is capped to the places left under the process limit. A resting entry beyond the cap stays on the
  record for the next start (no removal, one log line `chat not reconnected after restart`, reason `too_many_chats`).
- **P-8 (ending all chats).** `endAll` with any reason but `server_shutdown` also forgets every resting chat.
- **P-9 (true reason).** In `endTask`, `lifecycle.forget(taskId, reason)` runs before `remote.endTask`.
- **P-10 (details).** `started` reads `exits` from the record before it puts the new entry (carried for cause `restart`, 0
  otherwise); entries with `exits >= 3` are filtered out before `wanted` and the loop guard are computed and are removed with
  `ended_repeatedly`; `normalize` accepts `exits` only as a non-negative integer; the delayed write after the grace is tied to
  the process instance that exited (a stop or a replacement during the grace wins).
- **P-11 (not in scope, named).** A reconnect that is refused for a passing cause (`session_held_by_process`,
  `orphan_process_alive`, `error`) still drops the entry, as today. The kept logs will show whether that happens.

## Internal Plan Review
- **Ran:** yes (opus-plan-reviewer, opus). 11 findings: 2 high, 6 medium, 3 low.
- **Status:** all taken. High: wish read at boot before the setting is known (P-6); phone messages did not reset the count (P-3).
  Medium: queued reconnect could restart during the server's life (P-5); resting entries could push out running ones (P-7);
  `endAll` missed resting entries (P-8); failed log move truncated the log (P-2); wrong premise about the `.sh` script (P-2);
  criterion and spec disagreed on Connect now (P-3, criterion reworded). Low: reason order (P-9), details (P-10), one log
  generation is thin (P-2).

## Internal Architecture Review
- **Ran:** yes (architecture-internal-reviewer, opus). 9 findings: 1 high, 4 medium, 4 low. Verdict: build option 1 with the kept logs.
- **Status:** taken: do not present as the fix of the incident (framing above); cut the removal list (P-1); three log generations
  (P-2); wrong places for the log change (P-2); phone messages (P-3); queued-round race (P-5); `exits` carried explicitly (P-10);
  refused reconnect named as remaining gap (P-11). Decided differently: clean exit versus crash is NOT told apart (P-4), because
  the exit code after an end from the app is unmeasured and the operator's confirmed criterion says "ended by itself".

## External Plan Review
- **Verdicts:** glm = no verdict line (findings only) · openai = revise.
- **Reconciliation:** openai high "delayed handler must be tied to the process instance" (P-10, with tests for stop and replacement
  during the grace); "deliberate ends without a process must clear the entry" (P-8, and a test that ends a resting chat);
  "separate resting set duplicates state" (kept in memory on purpose, P-6, because deriving it from the file is what makes the
  boot read dangerous); "failed move must not truncate" (P-2). glm: the count's meaning made explicit (one self-end per server
  life, P-5); reset on every user message (P-3); wish check before the count check (P-10); a self-end during shutdown leaves the
  entry as it was, with its pid, so it still reconnects; a third script checked (`bootstrapper/lib/server.mjs` opens the log for
  append and needs no change).

## Architecture Review
- **Verdicts:** glm = approve · openai = revise.
- **Findings and reconciliation:** both name the removal list as the part to cut; cut (P-1). Both choose option 1. No other finding.

## Confidence Calibration
- **Boundaries touched:** the reconnect record `chat-live-<port>.json` (new field `exits`, old files read as 0); the production log files beside `server-manual.log` (three kept generations, written by `scripts/deploy-swap.mjs` only); the server log (one new line per removed record entry).
- **Empirical probes run:** production log and record read on 23 December 2026 (the record was empty at the 08:56 UTC start, the previous log overwritten: cause not provable, see Problem); a real browser run against the isolated stack in which the stand-in CLI exits on its own, the test server restarts and the chat is connected again without a click, twice, and is left out after the third end; an old record file without `exits` read back through a fresh reader.
- **Test Completeness Ledger:**

| Behaviour | Status | Evidence |
|---|---|---|
| A self-end with Remote Control wanted keeps a resting entry | tested | `chat-lifecycle-resting.test.ts` "keeps a resting entry while Remote Control is wanted, and logs no removal" |
| A self-end with Remote Control off removes the entry with one log line | tested | same file, "leaves the record when Remote Control is off, with one line naming the reason" |
| Stop, a new process or a server shutdown during the grace decide as before | tested | same file, the three "during the grace" tests |
| The count of self-ends is carried by a reconnect start and reset by a local message, a phone message and Connect now | tested | same file, the six "is reset / is carried / is not reset" tests |
| A resting chat is connected again at the next start | tested | `chat-reconnect-resting.test.ts` "connects again without a message and carries its count"; browser `chat-restart-reconnect.spec.ts` |
| Three self-ends in a row end the reconnecting, with reason `ended_repeatedly` | tested | `chat-reconnect-resting.test.ts` "is left out after three own ends in a row ..."; browser spec, third end |
| Running chats first, resting chats newest first and only as far as places are free | tested | same file, "comes after the running chats, newest first ..." |
| A chat that had a process in this server life is not started by the reconnect | tested | same file, "is not started again for a chat that had a process since this server started" |
| "End all chats" forgets resting chats and every chat that is only on the record, a shutdown does not | tested | `chat-lifecycle-resting.test.ts` "of all chats forgets the resting ones too, a server shutdown does not" and "of all chats also forgets a chat that is only on the record, so it does not come back" |
| An old record without a count reads as zero; only whole numbers are taken | tested | `chat-lifecycle-resting.test.ts` "reads an entry without a count as never ended by itself ..." |
| Three log generations are kept; a failed move appends instead of truncating | tested | `scripts/deploy-logs.test.mjs` (the `keepServerLogs` tests: three generations, held files at every slot, undo, leftover files) and `scripts/deploy-swap.test.mjs` ("a log that could not be moved is continued, never truncated", packaging) |
| The composition: record, lifecycle, reconnect and a real restart together | tested (integration) | browser `chat-restart-reconnect.spec.ts` "a chat whose process ended by itself is connected again after a restart, but not after three such ends in a row" |
| The log rotation on the production machine at a real deploy | untestable (`requires-prod-credential`) | a deploy from this session is forbidden; the helper is tested with an injected rename and real temp files |

- **Confidence-pattern check:** depth: the cap, the reset and the grace races each have a failing-first test; breadth: every amendment P-1 to P-10 maps to at least one row above; composition is shown in a real browser with two server restarts. Not shown: why the record was empty on 23 December 2026. This unit closes the one known gap (a self-ended chat left the record) and makes the next case explainable (removal log line, three kept logs); it does not claim to have fixed that incident.

## Code and doubt review: findings and what was done
- **Spec review, rounds 1 and 2 (rejected), round 3 (pass):** a failed last step of the log move lost the previous run's log (fixed: the log moves back and is appended to; a leftover `.moving` is taken in); a held second or third kept log was overwritten by the shift (fixed: only the oldest kept log may be replaced).
- **Doubt, medium, and code review, low (same point):** "end all chats" missed chats that are only on the record (left over the process limit, or still waiting for the reconnect at start), so one could be started after the view was switched off and on again. Fixed: `forgetResting` forgets every chat on the record for any reason but a server shutdown; test "of all chats also forgets a chat that is only on the record, so it does not come back".
- **Doubt, low:** repeating an interrupted rotation, or a missing `.1`, shifted the whole chain and replaced the oldest log although a slot was free. Fixed: the shift ends at the first free slot; test "a free slot ends the shift, older logs stay".
- **Code review, low, not changed:** the resting pass is cut to the free places once; a chat refused inside the cut leaves its place empty for this start and an older resting chat waits for the next start. Nothing is lost and the plan (P-7) asks for exactly this cut; trying further would add a second place where the limit is decided.
- **Code review, low:** the header of `chat-live-record.ts` now names the resting entries; the ledger row for the old record without a count names the right test file.

## External Code Review
Two models read the code diff (openai: revise, glm: approve).
- **openai, medium, fixed:** a current log that cannot be moved was continued without a line in the swap log. Now one warning names the file and the error code; the test "a log that cannot be moved says so and shifts nothing" checks it.
- **openai, medium, fixed:** with every slot filled, the oldest log was replaced before a held newer one stopped the rotation, so a log was lost and none gained. The oldest log now waits aside until the rotation is through, and a rotation that cannot finish is undone step by step; tests "a rotation that cannot finish is undone, the oldest log is not lost for nothing" and "with every slot filled the oldest log goes and nothing is left aside". The log tests moved into `scripts/deploy-logs.test.mjs`.
- **openai, low, not changed:** no browser case for a self-end with Remote Control off. It is covered by the unit test "leaves the record when Remote Control is off, with one line naming the reason"; a second restart test in the browser run would trip the reconnect's own loop guard (rounds per server home in ten minutes), which is why the one browser test covers both cases in sequence.
- **glm, low, checked, not changed:** `ended` without exit information removes the entry. The three callers were read: a fatal protocol signal and the manager's own end are deliberate ends; the child's exit passes its exit information exactly when the reason is `process_ended`.
- **glm, low, fixed:** the reconnect's `drop` line now passes its reason through the closed list too.
- **glm, low, not changed:** the test "a log that could not be moved is continued, never truncated" pins the wiring by source text; the behaviour of the helper is tested with real files. A stale id in the in-memory resting set is harmless (no record entry, no log line).
- **Confirming round at 246738ef (code review pass, doubt low, same point), fixed:** the undo of a rotation went on after one of its own steps failed and could then rename onto a log it had not moved back. The undo now stops at the first failed step; the next start sorts the files through the free slot. Test "an undo that cannot go on stops, it never renames onto a log it did not move back". The script tests under `scripts/` run on demand (`node --test`), not in CI, as before this change.
