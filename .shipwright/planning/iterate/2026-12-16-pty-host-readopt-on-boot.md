# Iterate Spec: re-adopt running terminal sessions after a server restart (iterate 2 of 2)

- **Run ID:** iterate-2026-12-16-pty-host-readopt-on-boot
- **Type:** feature
- **Complexity:** medium (cross-component: protocol, host, launcher, PtyManager, boot wiring)
- **Status:** implemented

## Goal

Iteration 1 (PR 753) lets a terminal outlive the server, but nothing picks it up again. This iteration re-adopts the
detached sessions of the PTY host when the server starts, keeps sessions by default while the host is on, prunes stale
runtime copies of earlier builds, and repairs the embedded terminal e2e spec 73 (red on main, not caused by the host).

## Acceptance Criteria

Frozen in `.shipwright/planning/iterate/iterate-2026-12-16-pty-host-readopt-on-boot/ac-record.jsonl` (five ACs on FR-01.28).

## Spec Impact

- **Classification:** modify
- **MODIFY:** FR-01.28 Embedded terminal: running terminals survive a server restart and are picked up again
- **ADD / REMOVE:** none

## Out of Scope

Active host version handover (a differing running host is only logged), dev mode (tsx; no compiled host there, so the
in-process fallback stays), a host session list or stop command in the UI, a macOS verification script, scroll-history
continuity beyond the existing snapshot and redraw path, server-side auto-resume of Claude.

## Design Notes

- **Protocol 3.** `spawn` carries a `key` (the task id, set by `PtyManager` through the spawn options), `sessions`
  answers carry `key` and `owned`, and a new `attach{id,cols,rows}` frame takes over a DETACHED session
  (`attached{info}` answers). A session another live connection owns is refused (`owned`); an unknown one answers
  `no_session`. Attach cancels the orphan timer, clears pause state and resizes to the server's size (the redraw nudge
  then repaints).
- **Server side.** `HostLink.listSessions()` / `adopt()` (5 s timeouts, resolve empty/null so a silent host never blocks
  boot), `HostHandle.adoptDetached()`, `PtySpawnChoice.adoptSessions(manager)`. `PtyManager.adopt()` re-checks the same
  program allowlist as spawn (rules 1 + 17) and refuses a task that already has a pty; duplicates are killed. Boot calls
  it once after the manager exists and never fails the boot.
- **Keeping stays opt-in** (`SHIPWRIGHT_PTY_HOST=1` plus `SHIPWRIGHT_PTY_HOST_KEEP_SESSIONS=1`). The doubt review showed
  that keep-by-default strands sessions on every boot that cannot adopt (host unusable, protocol change, host off):
  they keep running unseen for up to 6 h. Re-adoption needs the keep switch; flipping the default is a decision for
  after a trial period. As a guard the host refuses a second spawn with the key of a live session (`key_busy`), so a
  Resume cannot start a second Claude next to a detached one while the host holds it. The host does not count the
  spawning connection's own sessions (kill then respawn must work). If the link to the host drops while the server
  keeps running, a task whose pty was kept in the host is refused a new terminal instead of getting an in-process one.
- **Known limits (documented, not fixed here):** protocol bumps strand a kept session in the old host (needs a
  version-agnostic list/kill path, next iterate); an adopted session starts with an empty live mirror, so a shell shows
  only its prompt after the redraw (Claude repaints its own screen); a late attach after the 5 s timeout stays owned
  by the live link until the server stops; one data dir means one server; a task whose detached session was not adopted (second round still owned, host silent)
  has no terminal until the next server start or the 6 h orphan TTL (safe against a duplicate Claude, no on-demand adopt).
- **Pruning.** `installRuntime` removes `runtime/<hash>` dirs of other builds untouched for a day; a copy a running old
  host locks fails to delete silently and is retried at the next start.
- **PtyManager at its bloat ceiling.** `spawn` is split into `spawn` + private `register` shared with `adopt`;
  two long comments were shortened so the file does not grow.
- **Spec 73.** Cause: rule 33 moved pasted images to the central data dir and `append-gitignore` refuses with 409
  `data_not_in_repo`; the spec still expected repo-local writes, and it left fixture tasks behind (the harness guard
  failed the whole run). The spec now asserts the new behaviour and deletes its tasks.

## Affected Boundaries

| Producer (writes) | Consumer (reads) | Format |
|---|---|---|
| server host client | host process | NDJSON frames, now incl. `attach` and `key` |
| host process | server host client | NDJSON frames, now incl. `attached`, `key`, `owned` |

## Confidence Calibration

- **Boundaries touched:** the pipe/socket protocol (version 3).
- **Empirical probes run:** real compiled host + real node-pty + real pwsh: a new link lists the detached session by key,
  attaches, input and output work (`host-real.integration.test.ts`); spec 73 against the isolated stack, 9 of 9.
- **Test Completeness Ledger:** see F5 `test_completeness`.
- **Confidence-pattern check:** the full browser round trip (server restart with a tab open) is covered by the real-host
  test plus the existing attach/redraw specs, not by one restart e2e. Not verified on macOS.
