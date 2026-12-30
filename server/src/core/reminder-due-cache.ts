/*
 * reminder-due-cache.ts — the last `due` answer per project, so no page waits
 * for the reminder CLI (`uv run` + Python, seconds per project).
 *
 * A successful answer is served at once. It is replaced
 *   - in the background, when a store file it was read from changed (checked on
 *     every read, and every `SWEEP_EVERY_MS` by `sweep`, so a change made
 *     outside the WebUI is normally in place before the next poll) or it is
 *     older than `MAX_AGE_MS`;
 *   - in the foreground (the caller waits), when there is none, the UTC day it
 *     was read on is over (the due list changes by the day), it was not a
 *     success, or `invalidate` dropped it after a WebUI write.
 * Keys are project paths: an answer can never belong to another project.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { ReminderDueResult } from "./reminder-cli-runner.js";
import { resolveMainCheckout } from "./reminder-main-root.js";

export const MAX_AGE_MS = 60_000;
export const MIN_REFRESH_GAP_MS = 10_000;
export const SWEEP_EVERY_MS = 15_000;

const STORE_FILES = ["reminders.jsonl", "triage.jsonl", "triage.outbox.jsonl"];

/** mtime + size of every file `due` reads: the project's, the main checkout's, its worktrees' triage logs. */
export async function reminderSourceStamp(projectPath: string, storeKey: string | null): Promise<string> {
  const main = resolveMainCheckout(projectPath);
  const dirs = new Set([path.join(projectPath, ".shipwright"), path.join(main, ".shipwright")]);
  if (storeKey) dirs.add(path.dirname(storeKey));
  try {
    for (const name of await readdir(path.join(main, ".worktrees"))) dirs.add(path.join(main, ".worktrees", name, ".shipwright"));
  } catch {
    /* no worktrees */
  }
  const stamps = await Promise.all(
    [...dirs].sort().flatMap((dir) =>
      STORE_FILES.map(async (file) => {
        try {
          const s = await stat(path.join(dir, file));
          return `${dir}/${file}:${s.mtimeMs}:${s.size}`;
        } catch {
          return "";
        }
      }),
    ),
  );
  return stamps.filter(Boolean).join("|");
}

interface Entry {
  result: ReminderDueResult;
  readAt: number;
  day: string;
  stamp: string;
}

export interface ReminderDueCacheDeps {
  read: (projectPath: string) => Promise<ReminderDueResult>;
  sourceStamp?: (projectPath: string, storeKey: string | null) => Promise<string>;
  now?: () => number;
}

export function createReminderDueCache(deps: ReminderDueCacheDeps) {
  const sourceStamp = deps.sourceStamp ?? reminderSourceStamp;
  const now = deps.now ?? Date.now;
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<ReminderDueResult>>();
  /** Bumped by every write: a read that started before it is never stored. */
  let epoch = 0;

  const storeKeyOf = (e: Entry | undefined): string | null =>
    e?.result.kind === "ok" ? (e.result.storeKey ?? null) : null;

  function load(projectPath: string): Promise<ReminderDueResult> {
    const running = inflight.get(projectPath);
    if (running) return running;
    const startedAt = epoch;
    const day = today();
    const fetched = (async () => {
      // Stamped BEFORE the read: a change during it is noticed by the next check.
      const before = await sourceStamp(projectPath, storeKeyOf(entries.get(projectPath)));
      const result = await deps.read(projectPath);
      const storeKey = result.kind === "ok" ? (result.storeKey ?? null) : null;
      // The first answer names the store file; stamp again so it is included from now on.
      const stamp = entries.has(projectPath) || !storeKey ? before : await sourceStamp(projectPath, storeKey);
      if (startedAt === epoch) entries.set(projectPath, { result, readAt: now(), day, stamp });
      return result;
    })();
    const run: Promise<ReminderDueResult> = fetched.finally(() => {
      if (inflight.get(projectPath) === run) inflight.delete(projectPath);
    });
    inflight.set(projectPath, run);
    return run;
  }

  const refresh = (projectPath: string): void => {
    void load(projectPath).catch(() => entries.delete(projectPath)); // the next read then reports the failure
  };

  async function outdated(projectPath: string, e: Entry): Promise<boolean> {
    return e.day !== today() || (await sourceStamp(projectPath, storeKeyOf(e))) !== e.stamp;
  }

  return {
    async read(projectPath: string): Promise<ReminderDueResult> {
      const e = entries.get(projectPath);
      if (!e || e.result.kind !== "ok" || e.day !== today()) return load(projectPath);
      const age = now() - e.readAt;
      if (age >= MAX_AGE_MS) refresh(projectPath);
      // Not awaited: the stamp stats every worktree, and the answer goes out either way.
      else if (age >= MIN_REFRESH_GAP_MS) void outdated(projectPath, e).then((o) => o && refresh(projectPath));
      return e.result;
    },

    /** After a write through the WebUI: every project reading the same store waits for a fresh answer. */
    invalidate(projectPath: string): void {
      epoch++;
      const store = storeKeyOf(entries.get(projectPath));
      for (const [p, e] of entries) {
        if (p === projectPath || !store || storeKeyOf(e) === store) entries.delete(p);
      }
      inflight.clear(); // a run from before the write must not be joined
    },

    /** Refresh what changed on disk (or with the day) while nobody was asking. */
    async sweep(): Promise<void> {
      for (const [p, e] of entries) {
        if (now() - e.readAt >= MIN_REFRESH_GAP_MS && (await outdated(p, e))) refresh(p);
      }
    },

    prime(projectPaths: string[]): void {
      for (const p of projectPaths) refresh(p);
    },
  };
}
