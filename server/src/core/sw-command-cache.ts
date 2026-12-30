/*
 * sw-command-cache.ts — the result of each reading `sw` command of a 2.0 project,
 * answered at once from the last good run and refreshed behind the answer. With a
 * store, that run survives a server restart. Only a command never run waits.
 *
 * One run per project and argument list at a time, and failed ones are retried
 * one after another. A failed refresh keeps the
 * last good result, says why (`peek`), stays `stale` and is tried again a minute later.
 */

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwKeptStore } from "./sw-kept-store.js";
import { SW_MISSING_REASON } from "./sw-board.js";
import { runSw, SW_STATUS_TTL_MS } from "./sw-status-reader.js";

const SW_DOC_TIMEOUT_MS = 60_000;
const MAX_REASON = 300;

interface Entry {
  cwd: string;
  args: readonly string[];
  value?: string;
  /** Why the latest run gave no good result. */
  error?: string;
  /** A failure without any value, answered until the next run (`keepFailure`). */
  failed?: Promise<string>;
  running: Promise<string> | null;
  /** Null until a run of this server has ended. */
  finishedAt: number | null;
  /** `value` comes from disk and no run has succeeded since. */
  fromDisk: boolean;
  forgotten: boolean;
  /** No longer listed: nothing of this one entry is written or left on disk. */
  dropped?: boolean;
  /** Waits for its turn in the retry queue. */
  queued?: boolean;
}

export interface SwCommandCache {
  /** The last good output at once; the running command when there is none yet. */
  run(cwd: string, args: readonly string[], keepFailure?: boolean): Promise<string>;
  /** The run going on now, else a new one, however recent the last: its own outcome, never the kept result. */
  rerun(cwd: string, args: readonly string[]): Promise<string>;
  /** The command running now, whatever is already kept. */
  pending(cwd: string, args: readonly string[]): Promise<string> | null;
  /** What there is now, without starting anything. */
  peek(cwd: string, args: readonly string[]): { value?: string; error?: string };
  /**
   * True while any result of the project is served that is not from a successful
   * run: kept from before the start, or older than a run that failed. A failed
   * one that is due is run again. Without `args` all loaded results count.
   */
  stale(cwd: string, args?: readonly string[]): boolean;
  /** Drops the results of a project whose argument list `keep` refuses, on disk too. */
  retain(cwd: string, keep: (args: readonly string[]) => boolean): void;
  /** Drops everything of a project, on disk too; a running command writes nothing back. */
  forget(cwd: string): void;
  /** Changes when the project is forgotten: a longer job checks it before its next step. */
  epoch(cwd: string): number;
}

export function createSwCommandCache(opts: {
  spawn: CliChildSpawnFn;
  now: () => number;
  hasEntry: (projectPath: string) => boolean;
  /** False for an output that must neither replace a good one nor be kept on disk. */
  accepts: (args: readonly string[], output: string) => boolean;
  /** After a run whose output was accepted. */
  onFresh?: (cwd: string, args: readonly string[], output: string) => void;
  store?: SwKeptStore;
}): SwCommandCache {
  const { spawn, now, hasEntry, accepts, store } = opts;
  const entries = new Map<string, Entry>();
  const epochs = new Map<string, number>();
  let retries: Promise<unknown> = Promise.resolve();
  const keyOf = (cwd: string, args: readonly string[]) => [cwd, ...args].join("\n");
  const isStale = (e: Entry) => e.value !== undefined && (e.fromDisk || e.error !== undefined);
  const due = (e: Entry) => e.finishedAt === null || now() >= e.finishedAt + SW_STATUS_TTL_MS;

  function entryFor(cwd: string, args: readonly string[]): Entry {
    const key = keyOf(cwd, args);
    let entry = entries.get(key);
    if (!entry) {
      entry = { cwd, args, running: null, finishedAt: null, fromDisk: false, forgotten: false };
      const output = store?.load(cwd, args)?.output;
      if (output !== undefined && accepts(args, output)) {
        entry.value = output;
        entry.fromDisk = true;
      }
      entries.set(key, entry);
    }
    return entry;
  }

  function start(entry: Entry, keepFailure: boolean): Promise<string> {
    const { cwd, args } = entry;
    const startedAt = new Date(now()).toISOString();
    const result = runSw(cwd, ["-m", "sw", ...args], `${args[0]} command`, spawn, SW_DOC_TIMEOUT_MS);
    entry.running = result;
    entry.failed = undefined;
    const ended = () => {
      entry.running = null;
      entry.finishedAt = now();
    };
    // Without a good result there is nothing to keep, only the run to answer from.
    const nothingKept = () => {
      if (entry.value !== undefined) return;
      // A polled read keeps its failure, or each poll would start another process.
      if (keepFailure) entry.failed = result;
      else if (entries.get(keyOf(cwd, args)) === entry) entries.delete(keyOf(cwd, args));
    };
    result.then(
      (output) => {
        ended();
        if (!accepts(args, output)) {
          entry.error = `The ${args[0]} command printed a result that is not in the expected shape.`;
          nothingKept();
          return;
        }
        entry.value = output;
        entry.error = undefined;
        entry.fromDisk = false;
        if (entry.forgotten || entry.dropped) return;
        void store?.save(cwd, args, output, startedAt).then(() => {
          // Forgotten or no longer listed while it was written.
          if (entry.forgotten) return store.remove(cwd);
          if (entry.dropped) return store.prune(cwd, (a) => keyOf(cwd, a) === keyOf(cwd, args));
        });
        opts.onFresh?.(cwd, args, output);
      },
      (err: unknown) => {
        ended();
        entry.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
        nothingKept();
      },
    );
    return result;
  }

  const drop = (cwd: string, keep: (args: readonly string[]) => boolean, mark: "forgotten" | "dropped") => {
    for (const [key, entry] of entries) {
      if (entry.cwd !== cwd || keep(entry.args)) continue;
      entry[mark] = true;
      entries.delete(key);
    }
  };

  /** Failed reads again, one at a time across projects. */
  const retry = (entry: Entry) => {
    entry.queued = true;
    retries = retries.then(() => {
      entry.queued = false;
      if (entry.forgotten || entry.dropped || entry.running || !due(entry)) return;
      return start(entry, false).catch(() => {});
    });
  };

  return {
    run(cwd, args, keepFailure = false) {
      if (!hasEntry(cwd)) return Promise.reject(new Error(SW_MISSING_REASON));
      const entry = entryFor(cwd, args);
      if (!entry.running && due(entry)) start(entry, keepFailure);
      if (entry.value !== undefined) return Promise.resolve(entry.value);
      // Neither a value nor a run: only a kept failure leaves an entry like that.
      return (entry.running ?? entry.failed) as Promise<string>;
    },
    rerun(cwd, args) {
      if (!hasEntry(cwd)) return Promise.reject(new Error(SW_MISSING_REASON));
      const entry = entryFor(cwd, args);
      return entry.running ?? start(entry, false);
    },
    pending: (cwd, args) => entries.get(keyOf(cwd, args))?.running ?? null,
    peek(cwd, args) {
      const { value, error } = entryFor(cwd, args);
      return { value, error };
    },
    stale(cwd, args) {
      if (!hasEntry(cwd)) return false;
      const wanted = args ? [entryFor(cwd, args)] : [...entries.values()].filter((e) => e.cwd === cwd);
      let found = false;
      for (const entry of wanted) {
        if (!isStale(entry)) continue;
        found = true;
        // Only a failed one: a first run is left to whoever reads or primes it.
        if (!entry.running && !entry.queued && entry.finishedAt !== null && due(entry)) retry(entry);
      }
      return found;
    },
    retain(cwd, keep) {
      drop(cwd, keep, "dropped");
      void store?.prune(cwd, (args) => !keep(args));
    },
    forget(cwd) {
      epochs.set(cwd, (epochs.get(cwd) ?? 0) + 1);
      drop(cwd, () => false, "forgotten");
      void store?.remove(cwd);
    },
    epoch: (cwd) => epochs.get(cwd) ?? 0,
  };
}
