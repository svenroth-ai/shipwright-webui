/*
 * terminal-history.ts - the three promises about saved terminal history
 * (FR-01.28, iterate-2026-12-17-terminal-history; partly reverses ADR-088).
 *
 *   1. History off (scrollback max bytes 0): nothing is written to disk, so a
 *      snapshot file is not written either. The live in-memory screen copy of
 *      a RUNNING terminal stays (it is never persisted), but a snapshot already
 *      on disk from before the switch is not replayed.
 *   2. Clear: one call wipes the logs, the snapshot file AND the live screen
 *      copy, and a snapshot write that is already in flight cannot put the old
 *      screen back (clear wins).
 *   3. Retention: snapshots older than the retention period go too (own sweep).
 *
 * Kept out of pty-manager.ts / routes.ts on purpose (bloat ratchet).
 */

import type { HeadlessMirror } from "./headless-mirror.js";
import type { PtyManager } from "./pty-manager.js";
import type { ScrollbackStore } from "./scrollback-store.js";
import type { SnapshotStore } from "./snapshot-store.js";

/**
 * Erase every cell and the scrollback of the live mirror WITHOUT a full reset (RIS would drop the modes a
 * running program set once - mouse reporting, bracketed paste, cursor keys - and the replay would lack them).
 * On the alternate screen the normal buffer behind it is wiped too: leave, erase, enter again.
 */
export function mirrorClearSequence(alternateScreen: boolean): string {
  const erase = "\x1b[2J\x1b[3J";
  return alternateScreen ? `\x1b[?1049l${erase}\x1b[?1049h${erase}` : erase;
}

/** Wipe a live mirror in its own write order (settle queued output first so the buffer type read is current). Never throws. */
export async function resetLiveMirror(mirror: HeadlessMirror | null | undefined): Promise<void> {
  if (!mirror) return;
  await mirror.write("").catch(() => undefined);
  await mirror.write(mirrorClearSequence(mirror.isAlternateScreen)).catch(() => undefined);
}

/**
 * Per-task clear counter. A snapshot write captures the value BEFORE it
 * serializes the screen and re-checks it synchronously before the write is
 * queued; a clear in between bumps it, so the stale screen is dropped.
 */
export class HistoryClearFence {
  private readonly epochs = new Map<string, number>();

  current(taskId: string): number {
    return this.epochs.get(taskId) ?? 0;
  }

  bump(taskId: string): void {
    this.epochs.set(taskId, this.current(taskId) + 1);
  }

  /** `() => true` while no clear has happened since `current()` was read. */
  unchangedSince(taskId: string, epoch: number): () => boolean {
    return () => this.current(taskId) === epoch;
  }
}

/** Whether a snapshot already on disk may be replayed: not while history is off. */
export function diskReplayStore(
  scrollbackStore: ScrollbackStore | undefined,
  snapshotStore: SnapshotStore | undefined,
): SnapshotStore | undefined {
  return scrollbackStore?.disabled ? undefined : snapshotStore;
}

export interface ClearTerminalHistoryDeps {
  ptyManager: Pick<PtyManager, "clearHistory">;
  scrollbackStore?: ScrollbackStore;
  snapshotStore?: SnapshotStore;
}

const UUID_PATTERN = /^[0-9a-fA-F-]{36}$/;

/**
 * User-clear. Order: validate the id (nothing is touched for a bad one), the live copy (so nothing old can be
 * serialized again), then BOTH disk clears even if the first fails (a transient EBUSY on the logs must not leave the
 * old screen on disk); the snapshot clear drains a queued write before it unlinks. Throws the first disk failure
 * (loud); the caller maps the error to a status code.
 */
export async function clearTerminalHistory(
  deps: ClearTerminalHistoryDeps,
  taskId: string,
): Promise<void> {
  if (!UUID_PATTERN.test(taskId)) {
    throw Object.assign(new Error(`taskId does not match UUID pattern: ${taskId}`), { code: "invalid_task_id" });
  }
  await deps.ptyManager.clearHistory(taskId);
  const failures: unknown[] = [];
  for (const clear of [() => deps.scrollbackStore?.clear(taskId), () => deps.snapshotStore?.clear(taskId)]) {
    try {
      await clear();
    } catch (err) {
      failures.push(err);
    }
  }
  if (failures.length > 0) throw failures[0];
}
