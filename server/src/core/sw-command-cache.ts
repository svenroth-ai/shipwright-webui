/*
 * sw-command-cache.ts — the result of each reading `sw` command of a 2.0 project,
 * answered at once from the last good run and refreshed behind the answer. With a
 * store, that run survives a server restart. Only a command never run waits.
 *
 * One run per project and argument list at a time; a failed refresh keeps the
 * last good result and is tried again a minute later.
 */

import type { CliChildSpawnFn } from "./cli-child-spawn.js";
import type { SwDocumentStore } from "./sw-document-store.js";
import { SW_MISSING_REASON } from "./sw-board.js";
import { runSw, SW_STATUS_TTL_MS } from "./sw-status-reader.js";

const SW_DOC_TIMEOUT_MS = 60_000;

interface Entry {
  cwd: string;
  value?: string;
  /** A failure that is answered until the next run (`keepFailure`). */
  failed?: Promise<string>;
  running: Promise<string> | null;
  /** Null until a run of this server has ended. */
  finishedAt: number | null;
  /** `value` comes from disk and no run has ended since. */
  kept: boolean;
  forgotten: boolean;
}

export interface SwCommandCache {
  /** The last good output at once; the running command when there is none yet. */
  run(cwd: string, args: readonly string[], keepFailure?: boolean): Promise<string>;
  /** The command running now, whatever is already kept. */
  pending(cwd: string, args: readonly string[]): Promise<string> | null;
  /** True while a result from disk is served and no run has ended. */
  kept(cwd: string, args: readonly string[]): boolean;
  /** Drops everything of a project, on disk too; a running command writes nothing back. */
  forget(cwd: string): void;
}

export function createSwCommandCache(opts: {
  spawn: CliChildSpawnFn;
  now: () => number;
  hasEntry: (projectPath: string) => boolean;
  /** False for an output that must neither replace a good one nor be kept on disk. */
  accepts: (args: readonly string[], output: string) => boolean;
  store?: SwDocumentStore;
}): SwCommandCache {
  const { spawn, now, hasEntry, accepts, store } = opts;
  const entries = new Map<string, Entry>();
  const keyOf = (cwd: string, args: readonly string[]) => [cwd, ...args].join("\n");

  function entryFor(cwd: string, args: readonly string[]): Entry {
    const key = keyOf(cwd, args);
    let entry = entries.get(key);
    if (!entry) {
      entry = { cwd, running: null, finishedAt: null, kept: false, forgotten: false };
      const output = store?.load(cwd, args);
      if (output != null && accepts(args, output)) {
        entry.value = output;
        entry.kept = true;
      }
      entries.set(key, entry);
    }
    return entry;
  }

  function start(entry: Entry, args: readonly string[], keepFailure: boolean): Promise<string> {
    const startedAt = new Date(now()).toISOString();
    const result = runSw(entry.cwd, ["-m", "sw", ...args], `${args[0]} command`, spawn, SW_DOC_TIMEOUT_MS);
    entry.running = result;
    entry.failed = undefined;
    const ended = () => {
      entry.running = null;
      entry.finishedAt = now();
      entry.kept = false;
    };
    result.then(
      (output) => {
        ended();
        const good = accepts(args, output);
        if (good || entry.value === undefined) entry.value = output;
        if (good && !entry.forgotten) {
          void store?.save(entry.cwd, args, output, startedAt).then(() => {
            if (entry.forgotten) return store.remove(entry.cwd);
          });
        }
      },
      () => {
        ended();
        if (entry.value !== undefined) return;
        // A polled read keeps its failure, or each poll would start another process.
        if (keepFailure) entry.failed = result;
        else entries.delete(keyOf(entry.cwd, args));
      },
    );
    return result;
  }

  return {
    run(cwd, args, keepFailure = false) {
      if (!hasEntry(cwd)) return Promise.reject(new Error(SW_MISSING_REASON));
      const entry = entryFor(cwd, args);
      if (!entry.running && (entry.finishedAt === null || now() >= entry.finishedAt + SW_STATUS_TTL_MS)) {
        start(entry, args, keepFailure);
      }
      if (entry.value !== undefined) return Promise.resolve(entry.value);
      // Neither a value nor a run: only a kept failure leaves an entry like that.
      return (entry.running ?? entry.failed) as Promise<string>;
    },
    pending: (cwd, args) => entries.get(keyOf(cwd, args))?.running ?? null,
    kept: (cwd, args) => hasEntry(cwd) && entryFor(cwd, args).kept,
    forget(cwd) {
      for (const [key, entry] of entries) {
        if (entry.cwd !== cwd) continue;
        entry.forgotten = true;
        entries.delete(key);
      }
      void store?.remove(cwd);
    },
  };
}
