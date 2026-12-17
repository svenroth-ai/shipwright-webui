/*
 * snapshot-sweep.ts - retention for `<taskId>.snapshot` files (FR-01.28, iterate-2026-12-17-terminal-history).
 *
 * The scrollback sweep only knows `.log` / `.log.1`, so snapshots used to live forever. This sweep deletes a
 * snapshot whose last activity (see lastActivityMs) is older than the retention period when its task is not active and has no running
 * terminal. It runs also while history is off (a snapshot from before the switch must not outlive retention).
 * Deleting an old snapshot is irreversible by design. Age is re-read INSIDE the store's per-task queue and
 * active-ness is checked last, right before the unlink, so a write or a task that became active after the listing wins.
 */

import * as fsAsync from "node:fs/promises";
import * as path from "node:path";
import type { SnapshotStore } from "./snapshot-store.js";

const SNAPSHOT_FILE = /^([0-9a-fA-F-]{36})\.snapshot$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Last activity of a task's saved screen: the newer of the snapshot's and the output log's mtime. A skipped exit
 * write (the preservation gate keeps a richer old snapshot) leaves the snapshot mtime old although the task only just
 * stopped; the log is appended on every output, so it carries the task's real last activity (same clock as the log sweep).
 */
async function lastActivityMs(dir: string, taskId: string): Promise<number> {
  const snap = (await fsAsync.stat(path.join(dir, `${taskId}.snapshot`))).mtimeMs;
  const log = await fsAsync.stat(path.join(dir, `${taskId}.log`)).then((st) => st.mtimeMs, () => 0);
  return Math.max(snap, log);
}

export interface SnapshotSweepOpts {
  /** True for a task that is active or has a running terminal. Called again right before each delete. */
  isActive: (taskId: string) => boolean;
  maxFilesPerPass?: number;
  now?: () => number;
}

export interface SnapshotSweepResult {
  deleted: number;
  remaining: number;
  errors: number;
}

export async function sweepExpiredSnapshots(
  store: SnapshotStore,
  ttlDays: number,
  opts: SnapshotSweepOpts,
): Promise<SnapshotSweepResult> {
  const result: SnapshotSweepResult = { deleted: 0, remaining: 0, errors: 0 };
  const cutoffMs = (opts.now ?? Date.now)() - ttlDays * DAY_MS;
  const maxFiles = opts.maxFilesPerPass ?? 100;
  let names: string[];
  try {
    names = await fsAsync.readdir(store.dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return result;
    throw err;
  }
  const expired: Array<{ taskId: string; mtimeMs: number }> = [];
  for (const name of names) {
    const m = SNAPSHOT_FILE.exec(name);
    if (!m) continue;
    try {
      const mtimeMs = await lastActivityMs(store.dir, m[1]);
      if (mtimeMs < cutoffMs && !opts.isActive(m[1])) expired.push({ taskId: m[1], mtimeMs }); // isActive only for expired ones (it is not free)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") result.errors++; // gone meanwhile (a clear): nothing to do
    }
  }
  expired.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  for (const { taskId } of expired) {
    if (result.deleted >= maxFiles) {
      result.remaining++;
      continue;
    }
    try {
      const gone = await store.deleteIf(
        taskId,
        async () => (await lastActivityMs(store.dir, taskId)) < cutoffMs,
        () => !opts.isActive(taskId),
      );
      if (gone) result.deleted++;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") result.errors++;
    }
  }
  return result;
}
