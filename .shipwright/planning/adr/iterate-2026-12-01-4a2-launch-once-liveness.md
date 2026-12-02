# ADR (iterate-2026-12-01-4a2-launch-once-liveness): an assistant session starts once across servers, and a dead one is recorded, shown and resumed on request

Campaign `assistant-sessions`, WebUI unit 4A2. Mini-plan:
`.shipwright/planning/iterate/2026-12-01-4a2-launch-once-liveness-miniplan.md`.

## Context
WU 4A1 starts an assistant's task as Claude Code from the server, but its start-once guard was
per process: two WebUI servers sharing one task list, or one server after a restart, could run
a second `claude --session-id` for the same task. And a started session that died (idle reaper,
restart, terminal close, kill-on-delete) left the task stuck: `awaiting_external_start`, claim
held, every start path refusing, nothing on screen. Both were carried into 4A2 as MUSTs.

## Decision
1. **Start once on the task row.** `assistantSession {runId, assistant, mode, startedAt, owner
   {pid, instance}, interruptedAt?, interruptReason?}` (`core/task-assistant-session.ts`, a side
   field like `leadTaskKind`). The start route writes it with a compare-and-set inside
   `SdkSessionsStore.persist(underLock)`, under the task list's lock, after the 3-way merge and
   BEFORE the pty exists. Refusals: 409 `already_started` (with the liveness), 409
   `session_of_another_assistant`, 409 `terminal_stopping`, 503 `state_not_saved` (nothing
   started). A failed spawn takes the record back by `runId`; a failed write takes it back in
   memory and re-reads the row from disk.
2. **Liveness** (`GET .../start-in-terminal`, same auth as the POST): not_started, running,
   waiting_for_you (permission prompt or trust dialog with the CLI's menu on screen),
   did_not_start (no transcript 120 s after the start), running_elsewhere (owner pid alive,
   another server), interrupted, done. A Claude Code pty in this server outranks a recorded
   interruption.
3. **Interrupted is recorded** on the row by the pty exit listener (only for the run that pty
   was spawned for), one boot pass, liveness reads and the start route. The WebUI never restarts
   a session by itself; a new start by the same assistant resumes it (`claude --resume <uuid>`
   with the same freshly checked perimeter), without a transcript it starts fresh. A session
   whose starter is unknown (started by 4A1, recorded by the boot pass) is never resumed.
4. **Reaper grace.** An assistant's Claude Code pty is reaped after 4x the idle timeout (48 h at
   the 12 h default); at the ordinary timeout the inbox lists an "idle, closes at" notice first.
   Timers above 2^31-1 ms wait in steps.
5. **Surfaces.** Inbox kind `assistant_session` (interrupted / idle; presence-gated), an
   "interrupted" chip on the board card. A row with a record stays an assistant's task: no
   shell, no ordinary launch, no fork, also after the claim is released.

## Consequences
- Every start writes the task list once more before the spawn; a task list that cannot be
  written starts nothing (503) instead of running unrecorded.
- LW 4B must map `already_started` to "running, keep the claim", `state_not_saved` to "retry",
  and use the GET for liveness. The 4A1 ordering rule stands: no release to an operator running
  the daemon before LW 4B lands.
- One server per machine stays the supported setup; two servers on this build sharing a task
  list are safe; mixed versions are not supported.

## Residual risk accepted
- A reused pid makes a dead owner read `running_elsewhere` (no lease).
- After a resume, `did_not_start` never fires (the transcript already exists).
- The boot pass marks a 4A1-era row interrupted even if an older server still runs it.
- A hard WebUI kill may leave a ConPTY claude.exe alive; the boot pass then records `owner_gone`
  (doubt D5; live check carried to 4A3).
- A killed terminal that never exits blocks a new start for 30 s only, then a resume may run
  beside it.
- If re-reading the row after a failed write also fails, the merge baseline stays stale until
  the next good read.
- Owner pid and instance reach the client (no secret). The liveness GET is audited per call on
  the browser path; only the daemon should poll it.
- `--resume` with the full perimeter and the waiting cues are not live-verified (4A3's gate).

## Rejected alternatives
- A standing 60 s sweep (first draft): both external architecture legs and the plan review
  called it proportionality debt; the boot pass, the exit listener and reads cover the cases.
- Interrupted derived on every read, never stored (glm architecture leg): other servers and the
  daemon could not see a session that died on a server nobody asks; the record is the shared
  fact, and the derivation still runs on read.
- An explicit `starting` phase in the record (openai plan leg): the in-process
  `STARTS_IN_FLIGHT` guard plus the re-check under the lock close the pre-spawn window with one
  record shape.
- Killing the operator's pre-claim shell (`shell_terminal_open`): it is the operator's terminal.

## Architecture Review
Internal (architecture-internal-reviewer, opus): approve. External: glm `revise`, openai
`revise` (both: option A without the 60 s sweep). No reject; applied (sweep dropped).

## Internal Plan Review (opus-plan-reviewer, opus)
| Severity | Finding | Disposition |
|---|---|---|
| high | another assistant could resume a session it did not start | accepted-and-fixed: `assistant` in the record, 409 `session_of_another_assistant` |
| high | a released claim makes the row look ordinary (shell, launch) | accepted-and-fixed: a record marks the task an assistant's |
| medium | start route and reads invent `owner_unknown` for 4A1 rows | accepted-and-fixed: refused as 4A1 did; only the boot pass records them |
| medium | idle timer overflow above 2^31-1 ms | accepted-and-fixed: stepped waits, ten-day test |
| medium | exit listener reads the current run, not its own | accepted-and-fixed (and hardened again after the doubt review) |
| medium | waiting cues match the model's own prose | accepted-and-fixed: the CLI's menu marker is required too |
| low | PID reuse, mixed versions, audit per GET, owner fields to client | accepted: residual risk above |

## External-Plan-Review-Findings (glm revise, openai revise)
| Severity | Finding | Disposition |
|---|---|---|
| high | outcome-unknown spawn releases the slot (glm) | accepted-and-fixed: the record is taken back only when no pty exists |
| high | liveness can mark the reserved slot interrupted before the spawn (openai) | accepted-and-fixed: `STARTS_IN_FLIGHT` reads running and blocks the write under the lock |
| high | 4A1 rows never swept (openai) | accepted-and-fixed: the boot pass records them with an unknown starter |
| medium | done precedence in recordInterrupted (glm) | accepted-and-fixed: done is checked under the lock |
| medium | mixed-version servers (glm) | accepted: documented constraint |
| medium | prompt vs timeout precedence (openai) | accepted-and-fixed: waiting_for_you before did_not_start |
| medium | 4A1 audit rotation in the shared registry (glm) | rejected-with-reason: not this unit's; carried to 4A3 |
| medium | two ordinary browser attaches (openai) | rejected-with-reason: the ordinary launch path is unchanged; the launch-once latch test covers it |

## Self-Review
1. Spec Compliance — pass: four unit ACs, the two spike ACs and both carried MUSTs map to tests; open items carried to 4A3.
2. Error Handling — pass: a start that cannot be recorded starts nothing (503); a failed spawn rolls back by run id; listener and boot pass never throw.
3. Security Basics — pass: the GET uses the start auth; no secret in record or answers; no shell for an assistant task even after the claim is released; fork refused.
4. Test Quality — pass: two real stores with the real lock on one temp file; the real auth chain; deterministic timers.
5. Performance Basics — pass: no standing timer; one boot pass; liveness does one transcript lookup.
6. Naming & Structure — pass: new modules under 300 lines; grandfathered files within baseline (pty-manager 1359/1366, sdk-sessions-store 591/591, external/routes 240/240).
7. Affected Boundaries — pass: the task-row record probed through the real store (below); inbox kind mirrored on the client.
8. Test Hygiene Probe — pass: no findings.

## Stage-1 Spec Review (spec-reviewer, opus) — PASS
Non-blocking: record deferred items (done: 4A3 spec) and update the mini-plan for the dropped sweep (done).

## External-Code-Review-Findings (glm revise, openai revise)
| Severity | Finding | Disposition |
|---|---|---|
| high | the boot pass gave a 4A1 transcript to the current claimant (openai) | accepted-and-fixed: unknown starter, never resumed |
| medium | metadata-only transcript reads running forever (openai) | accepted, not fixed: when the CLI first writes the transcript file is not verified here; checking for a first turn instead of the file is carried to 4A3's live gate |
| medium | live Claude pty with no saved start reads not_started (openai) | accepted-and-fixed |
| medium | idle notice dropped after claim release (openai, glm) | accepted-and-fixed |
| medium | ordinary launch test bypasses the browser path (openai) | accepted: the ordinary launch path is unchanged; covered by the e2e launch specs at F0.5 |
| medium | recordInterrupted / releaseStartSlot without memory rollback (glm) | accepted-and-fixed: `writeRow` |
| low | non-claude pty with own-instance record reads interrupted (glm) | accepted: documented next to `shell_terminal_open` |
| low | `stateSaved:false` no longer returned (glm) | accepted: contract carried to 4A3/LW 4B |
| low | boot sweep before store load (glm) | rejected-with-reason: the store loads before the routes are wired (`index.ts`) |

## Stage-2 Code Review (code-reviewer, opus) — PASS, 1 medium + 7 low
| Finding | Disposition |
|---|---|
| medium: unknown-owner notice says "start it again" and names "unknown" | accepted-and-fixed: `resumable: false` text, never names "unknown" |
| recorded interruption outranks a live pty | accepted-and-fixed |
| spawn throws after a process started: exit unrecorded | accepted-and-fixed |
| two guards untested | accepted-and-fixed |
| temp folder leak | accepted-and-fixed |
| module-level singletons | rejected-with-reason: one start router per process; injecting them costs lines in two baselined wiring files |
| resume decision depends on the watcher index | rejected-with-reason: `findByUuid` scans the disk directly |
| inbox reads leadwright.json per poll | accepted: same cost as the other presence-gated inbox sources |

## Stage-3 Doubt Review (doubt-reviewer, opus) — 1 high, 2 medium, 2 low
| Doubt | Disposition |
|---|---|
| high: a late exit of a killed pty tears down the new pty and marks the new run interrupted; a second claude can run | accepted-and-fixed: cleanup only for its own entry; run keyed by the pty; 409 `terminal_stopping` until the killed pty exits (30 s bound) |
| medium: a failed write leaves a stale merge baseline | accepted-and-fixed: the row is re-read from disk after a failed write |
| medium: the create gate's disk fallback ignores the record | accepted-and-fixed |
| low: an unrecorded exit reads running_elsewhere on other servers | accepted-and-fixed: one retry |
| low: a hard kill may leave claude.exe alive | accepted: residual, live check carried to 4A3 |

## Confidence Calibration
Boundary: the task row in `sdk-sessions.json` (producer: the start route, the exit listener, the boot
pass; consumers: other WebUI servers, the client, Leadwright's claim writer). Probe: two real
`SdkSessionsStore` instances with the real lock on one temp file.
| Probe | Result |
|---|---|
| 1. record survives a stale writer's unrelated save; the stale store sees it | no finding |
| 2. a second start from the stale store | no finding: `already_started` |
| 3. fresh process reads the record back field for field | no finding |
| 4. interruption survives a stale save; two concurrent resumes | no finding: exactly one wins |
| 5. release restores the interrupted record; a stale release is a no-op | no finding |
| 6. malformed record on disk | no finding: dropped, the row loads |
| 7. task list with a UTF-8 BOM | FINDING (store, not this unit): loads 0 rows and the next save writes an empty list; 4A2 adds no save on an empty store; carried to 4A3 as a high item for a store fix |
| 8. CRLF file, non-ASCII title, record round trip | no finding |
| 9. unknown extra field inside the record | no finding: the record stays readable |

Asymptote reached: two consecutive no-finding probes after the finding. Not probed (4A3's live
gate): a real claude.exe resume, real waiting cues, a hard-kill survivor.
