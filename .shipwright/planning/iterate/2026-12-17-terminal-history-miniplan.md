# Mini-Plan: terminal-history

Run ID: iterate-2026-12-17-terminal-history

## Verified on current main (3e78e446b)
1. History off: `index.ts` wires the headless mirror + snapshot store independent of `terminalScrollbackMaxBytes`; `flushMirrorSnapshot` / `finalizeMirrorSnapshot` write -> defect confirmed (test red).
2. Clear: `routes.ts` clear-scrollback called only `scrollbackStore.clear` -> snapshot file + live mirror survive; flush on detach writes the old screen back -> confirmed.
3. Sweep: `ScrollbackStore.sweepExpired` matches `.log(.1)` only and returns early when disabled; no code ever deletes `.snapshot` except task delete -> confirmed.

## Files
- NEW `server/src/terminal/terminal-history.ts` - `HistoryClearFence`, `clearTerminalHistory`, `diskReplayStore`, mirror-clear sequence.
- NEW `server/src/terminal/snapshot-sweep.ts` - retention sweep for `.snapshot`.
- EDIT `pty-manager.ts` - `snapshotPersist` (false when scrollback store disabled), fence-guarded flush/finalize, `clearHistory()`.
- EDIT `snapshot-store.ts` - `deleteIf` (inside per-task write queue), `clear()` does not create a missing directory.
- EDIT `routes.ts` - clear route -> `clearTerminalHistory`; WS ctx gets `diskReplayStore(...)`.
- EDIT `index.ts` - no `snapshotStore.init()` while history is off; boot + daily snapshot sweep.
- EDIT spec FR-01.28 (AC19, AC20 changed; new AC appended), decision drop, changelog drop, docs.

## Work breakdown
1. Red tests that list the scrollback directory (terminal-history.test.ts, snapshot-sweep.test.ts).
2. History off: PtyManager does not persist; WS replay ignores disk snapshots; index skips init.
3. Clear: fence epoch + RIS/ED3 into the live mirror (ordered through the mirror's own write queue) + scrollback clear + snapshot clear (drains queued write).
4. Sweep: oldest-first, bounded, active re-checked inside the snapshot's per-task queue.
5. Spec, decision record, E2E spec, docs.

## Test strategy
Unit/integration on disk listings (real PtyManager, real HeadlessMirror, real stores, real clear route and WS handler). One Playwright flow against the isolated stack for the clear route + replay.

## Alternative approach
Stop creating the mirror when history is off (no live restore). Smaller code, but drops the live reconnect restore that history-off users keep today and which the unit's decision keeps.
