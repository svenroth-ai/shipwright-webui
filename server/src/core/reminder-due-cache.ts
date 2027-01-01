/*
 * reminder-due-cache.ts — the last `due` answer per project, so no page waits
 * for the reminder CLI (`uv run` + Python, seconds per project).
 *
 * A successful answer is served at once. It is replaced
 *   - in the background, when a store file it was read from changed (checked on
 *     every read, and every `SWEEP_EVERY_MS` by `sweep`, so a change made
 *     outside the WebUI is normally in place before the next poll) or it is
 *     older than `MAX_AGE_MS`. A failure is served as that failure and retried
 *     in the background, so a broken project never holds up the others;
 *   - in the foreground (the caller waits), when there is none, the UTC day it
 *     was read on is over (the due list changes by the day), or `invalidate`
 *     dropped it after a WebUI write (reminder or triage).
 * After a restart the last good answer of the earlier server is served, marked,
 * while the CLI is asked behind it.
 * Keys are project paths: an answer can never belong to another project.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { ReminderDueResult } from "./reminder-cli-runner.js";
import type { runTriageCli } from "./triage-cli-runner.js";
import type { ReminderDueKept } from "./reminder-due-kept.js";
import { resolveMainCheckout } from "./reminder-main-root.js";

export const MAX_AGE_MS = 60_000;
export const MIN_REFRESH_GAP_MS = 10_000;
export const SWEEP_EVERY_MS = 15_000;

const STORE_FILES = ["reminders.jsonl", "triage.jsonl", "triage.outbox.jsonl"];

const ownDirs = (projectPath: string): string[] =>
  [projectPath, resolveMainCheckout(projectPath)].map((root) => path.join(root, ".shipwright"));

/** One store, however it was spelled: Windows ignores case and slash direction. */
export const comparableStoreKey = (storeKey: string): string =>
  process.platform === "win32" ? storeKey.toLowerCase().replaceAll("\\", "/") : storeKey;

const comparable = (dir: string): string =>
  process.platform === "win32" ? path.resolve(dir).toLowerCase() : path.resolve(dir);

async function stampDirs(dirs: Iterable<string>): Promise<string> {
  const stamps = await Promise.all(
    [...new Set(dirs)].flatMap((dir) =>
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
  return [...new Set(stamps.filter(Boolean))].sort().join("|");
}

/** The stamp of the store's folder, when `due` named one outside the project's own; else empty. */
export async function reminderStoreStamp(projectPath: string, storeKey: string): Promise<string> {
  const dir = path.dirname(storeKey);
  return ownDirs(projectPath).some((own) => comparable(own) === comparable(dir)) ? "" : stampDirs([dir]);
}

const joinStamps = (a: string, b: string): string =>
  [...new Set([...a.split("|"), ...b.split("|")].filter(Boolean))].sort().join("|");

/** mtime + size of every file `due` reads: the project's, the main checkout's, its worktrees' triage logs. */
export async function reminderSourceStamp(projectPath: string, storeKey: string | null): Promise<string> {
  const main = resolveMainCheckout(projectPath);
  const dirs = ownDirs(projectPath);
  try {
    for (const name of await readdir(path.join(main, ".worktrees"))) dirs.push(path.join(main, ".worktrees", name, ".shipwright"));
  } catch {
    /* no worktrees */
  }
  const own = await stampDirs(dirs);
  return storeKey ? joinStamps(own, await reminderStoreStamp(projectPath, storeKey)) : own;
}

interface Entry {
  result: ReminderDueResult;
  readAt: number;
  day: string;
  stamp: string;
}

export interface ReminderDueCacheDeps {
  read: (projectPath: string) => Promise<ReminderDueResult>;
  kept?: ReminderDueKept;
  sourceStamp?: (projectPath: string, storeKey: string | null) => Promise<string>;
  storeStamp?: (projectPath: string, storeKey: string) => Promise<string>;
  now?: () => number;
}

/** Every cache of this process, so a writer outside the reminder routes can reach them. */
const invalidators = new Set<(projectPath: string) => void>();

export function invalidateReminderDue(projectPath: string): void {
  for (const invalidate of invalidators) invalidate(projectPath);
}

/** `due` also lists expired triage parks: a triage write through the WebUI drops the kept answers. */
export function droppingReminderDue(write: typeof runTriageCli): typeof runTriageCli {
  return async (input, deps) => {
    try {
      return await write(input, deps);
    } finally {
      // Whatever the outcome: a failed or timed-out write may have been applied.
      if (input.operation !== "show") invalidateReminderDue(input.projectRoot);
    }
  };
}

export function createReminderDueCache(deps: ReminderDueCacheDeps) {
  const sourceStamp = deps.sourceStamp ?? reminderSourceStamp;
  const storeStamp = deps.storeStamp ?? reminderStoreStamp;
  const now = deps.now ?? Date.now;
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<ReminderDueResult>>();
  /** Bumped by every write: a read that started before it is never stored. */
  let epoch = 0;
  /** Dropped by a write: their next read waits, and the kept answer is not for them. */
  const dropped = new Set<string>();

  const storeKeyOf = (e: Entry | undefined): string | null =>
    e?.result.kind === "ok" ? (e.result.storeKey ?? null) : null;

  function load(projectPath: string): Promise<ReminderDueResult> {
    const running = inflight.get(projectPath);
    if (running) return running;
    const startedAt = epoch;
    const day = today();
    const fetched = (async () => {
      // Stamped BEFORE the read: a change during it is noticed by the next check.
      const known = storeKeyOf(entries.get(projectPath));
      const before = await sourceStamp(projectPath, known);
      let result: ReminderDueResult;
      try {
        result = await deps.read(projectPath);
      } catch {
        result = { kind: "failed", reason: "The reminder check failed unexpectedly." };
      }
      const storeKey = result.kind === "ok" ? (result.storeKey ?? null) : null;
      // The first answer names the store file: add only its folder, so the stamp of the others stays the earlier one.
      const stamp = !known && storeKey ? joinStamps(before, await storeStamp(projectPath, storeKey)) : before;
      if (startedAt === epoch) {
        entries.set(projectPath, { result, readAt: now(), day, stamp });
        if (result.kind === "ok") void deps.kept?.save(projectPath, result, day);
      }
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

  const invalidate = (projectPath: string): void => {
    epoch++;
    const comparableKeyOf = (e: Entry | undefined): string | null => {
      const key = storeKeyOf(e);
      return key === null ? null : comparableStoreKey(key);
    };
    const store = comparableKeyOf(entries.get(projectPath));
    for (const [p, e] of entries) {
      if (p === projectPath || !store || comparableKeyOf(e) === store) {
        entries.delete(p);
        dropped.add(p);
      }
    }
    dropped.add(projectPath);
    inflight.clear(); // a run from before the write must not be joined
    // Nor may what an earlier server read come back: this project's, and whatever reads the same store.
    const keptKey = deps.kept?.storeKey(projectPath);
    const written = store ?? (keptKey ? comparableStoreKey(keptKey) : null);
    const main = resolveMainCheckout(projectPath);
    deps.kept?.clear(
      (p, key) => p === projectPath || resolveMainCheckout(p) === main || (written !== null && key !== null && comparableStoreKey(key) === written),
    );
  };
  invalidators.add(invalidate);

  return {
    /** `fresh`: the operator asked to check again, so a kept failure is not an answer. */
    async read(projectPath: string, fresh = false): Promise<ReminderDueResult> {
      const e = entries.get(projectPath);
      const last = !e && !fresh && !dropped.has(projectPath) ? deps.kept?.load(projectPath, today()) : null;
      if (last) {
        refresh(projectPath);
        return { ...last, lastKnown: true };
      }
      if (!e || e.day !== today() || (fresh && e.result.kind !== "ok")) return load(projectPath);
      const age = now() - e.readAt;
      const retry = e.result.kind !== "ok" && age >= MIN_REFRESH_GAP_MS;
      if (retry || age >= MAX_AGE_MS) refresh(projectPath);
      // Not awaited: the stamp stats every worktree, and the answer goes out either way.
      else if (age >= MIN_REFRESH_GAP_MS) void outdated(projectPath, e).then((o) => o && refresh(projectPath));
      return e.result;
    },

    /** After a write through the WebUI: every project reading the same store waits for a fresh answer. */
    invalidate,

    /** Refresh what failed, or changed on disk (or with the day), while nobody was asking. */
    async sweep(): Promise<void> {
      for (const [p, e] of entries) {
        if (now() - e.readAt >= MIN_REFRESH_GAP_MS && (e.result.kind !== "ok" || (await outdated(p, e)))) refresh(p);
      }
    },

    prime(projectPaths: string[]): void {
      for (const p of projectPaths) refresh(p);
    },
  };
}
