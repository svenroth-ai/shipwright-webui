# Mini-Plan: 4a2-launch-once-liveness

- **Run-ID:** iterate-2026-12-01-4a2-launch-once-liveness
- **Campaign:** assistant-sessions, unit 4A2 (brief 4b; spike WU S liveness verdicts; 4A1 carried MUSTs)
- **Complexity:** medium (spec floor; Step 3.4 effective medium)

## Problem

WU 4A1 starts an assistant task's Claude Code session server-side. Three gaps remain:
1. Start-once is per process only (an in-memory `inFlight` set). Two WebUI servers sharing
   `registryDir`, or one server after a restart, can both run `claude --session-id <uuid>` for
   one claimed task (4A1 doubt review, MUST).
2. A started session that dies (idle reaper, restart, terminal close, Claude exit) leaves the task
   `awaiting_external_start` with the claim held; the start route refuses (`session_already_exists`),
   the ordinary launch and the shell are refused, nothing surfaces it (4A1 doubt review, MUST).
3. No liveness answer (spike: "waiting for you", "did not start"), and the 12 h idle reaper treats an
   assistant session like any shell.

## Approach

- **Row record + compare-and-set.** New task-row field `assistantSession {runId, mode, startedAt,
  owner {pid, instance}, interruptedAt?, interruptReason?}` (side-field module, soft-dropped when
  malformed). `SdkSessionsStore.persist(underLock)` runs a callback on the merged rows inside the
  existing proper-lockfile critical section; `claimStartSlot` uses it to set the record +
  `awaiting_external_start` + `launchedAt` BEFORE the spawn, refusing when the slot is not the one
  planned (`free` / `interrupted`). Spawn failure: `releaseStartSlot` restores by `runId`. A failed
  write restores memory too and starts nothing (503 `state_not_saved`).
- **Liveness (`assessLiveness`, pure):** not_started / running / waiting_for_you (permission prompt
  or trust dialog in the bottom 20 lines of the headless mirror) / did_not_start (no transcript
  120 s after start) / running_elsewhere (owner pid alive, other instance) / interrupted / done.
- **Interrupted is recorded** on the row (`recordInterrupted`, CAS by runId, re-checked under the
  lock that no pty appeared) by: the pty exit listener (new `PtyManager.setExitListener`, only for
  the run its pty was spawned for), one boot pass (rows with a record, and 4A1-era rows with an
  unknown starter that no assistant may resume), the GET liveness route, the start route. The
  standing 60 s sweep of the first draft was dropped after the external reviews.
- **Restart on request only**: the start route accepts an interrupted row; with a transcript it
  resumes (`claude --resume <uuid>` + the same freshly checked perimeter, no name, no prompt),
  without one it starts fresh. The WebUI never restarts by itself.
- **GET `/api/external/tasks/:id/start-in-terminal`** = liveness, same auth as the POST, presence
  gated, assistant tasks only.
- **Reaper:** a Claude-program pty gets 4x the timeout (48 h default); at the ordinary timeout a
  hint is recorded (`PtyManager.idleHint`) which the inbox lists with the close time.
- **Surfacing:** inbox kind `assistant_session` (interrupted | idle), presence-gated in the wiring;
  board chip "interrupted" next to the assistant pill.
- **Launch-once mirror:** already server-side (`hadDataWritten` latch -> `ptyReused`); proved with
  tests for both the assistant pty and an ordinary shell (unchanged command path).
- **Cheap carried low:** fork of an assistant's task refused (same `launchRefusal`).

## Alternative approach considered

Exempt Claude-program ptys from the idle reaper entirely and keep start-once in memory, deferring
liveness/resume. Rejected because it leaves the cross-process MUST open and a restart still strands
the claim.

## Risks

- PID reuse: a dead owner whose pid is reused reads `running_elsewhere` until that pid exits.
- `--resume` with the perimeter flags is not live-verified here (live gate is WU 4A3).
- Screen heuristics for "waiting for you" can drift with CLI versions.
