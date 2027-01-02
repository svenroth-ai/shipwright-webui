/*
 * sw-status-reader.ts — the ONE way the WebUI reads a Shipwright 2.0 project:
 * `python -m sw status --json` in the project folder. The WebUI never reads
 * the files of Shipwright 2.0 itself; board, and later Inbox and Triage, take
 * what they need from this snapshot.
 *
 * The command takes many seconds on a large project, and the board polls
 * every few seconds, so `read()` never waits: it answers from the last result
 * and starts at most one refresh per project in the background. The last good
 * result is also kept on disk (core/sw-kept-store.ts) and shown after a restart.
 *
 * Fixed argument list, no shell, time limit. It runs code from the project
 * folder (and `sw` may itself call git and the code host), so callers only pass projects the operator set to 2.0.
 */

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";
import { checkSwStatus, parseSwStatus } from "./sw-status-parse.js";
import { createSwKeptStore, type SwKeptStore } from "./sw-kept-store.js";

export { parseSwStatus, SW_STATUS_SCHEMA_VERSION } from "./sw-status-parse.js";
import type { SwChange, SwStatus } from "./sw-status-types.js";
import { NO_CWD_LOOKUP, swPython } from "./sw-python.js";
export type { SwCampaign, SwCampaignMember, SwChange, SwStatus } from "./sw-status-types.js";
export const SW_STATUS_ARGS: readonly string[] = ["-m", "sw", "status", "--json"];
/** The status is one more argument list of the kept results. */
export const SW_STATUS_KEPT_AS: readonly string[] = SW_STATUS_ARGS.slice(2);
export const SW_STATUS_TIMEOUT_MS = 180_000;
/** A queued read nobody asked about for this long is dropped, e.g. after a switch back to 1.0. */
export const SW_STATUS_WANTED_MS = 30_000;
/** Shortest pause after a finished read; a slower read is followed by a pause as long as itself. */
export const SW_STATUS_PAUSE_MS = 10_000;
/**
 * How long the other `sw` readers (core/sw-documents.ts) keep a result. Also the
 * shortest pause for readers other than the board, e.g. the Inbox every page polls.
 */
export const SW_STATUS_TTL_MS = 60_000;
const MAX_OUTPUT_CHARS = 32 * 1024 * 1024;
const MAX_REASON = 300;

export interface SwSnapshot {
  /** Last successful result; kept when a later read fails. */
  status: SwStatus | null;
  /** Why the latest read failed; null when it succeeded or none finished. */
  error: string | null;
  /** When the read that produced `status` started (ISO time): its age. */
  readAt?: string;
}

export type SwRun = (cwd: string) => Promise<string>;

/** Runs the status command; rejects with a plain sentence. A timeout ends the whole process tree. */
export function runSwStatus(
  cwd: string,
  spawn: CliChildSpawnFn = defaultCliChildSpawn,
  timeoutMs = SW_STATUS_TIMEOUT_MS,
): Promise<string> {
  return runSw(cwd, SW_STATUS_ARGS, "status command", spawn, timeoutMs);
}

/** The reason of a `sw` stop, `{"step":"stop","reason":...}`; otherwise the last line of the output. */
function failure(output: string): string | undefined {
  const last = output.trim().split("\n").pop()?.trim();
  try {
    const reason = (JSON.parse(last ?? "") as { reason?: unknown }).reason;
    return typeof reason === "string" ? reason : last;
  } catch {
    return last;
  }
}

/** Runs one `sw` command in a project or worktree folder, with `input` on stdin if given; `what` names it in the error sentence. */
export async function runSw(
  cwd: string,
  args: readonly string[],
  what: string,
  spawn: CliChildSpawnFn,
  timeoutMs: number,
  input?: string,
): Promise<string> {
  // Never a bare name: the working folder is the project's (sw-python.ts).
  const python = swPython.path(cwd);
  if (!python) throw new Error(swPython.refusal(cwd));
  const result = await spawn(python, [...args], {
    cwd,
    timeoutMs,
    input,
    maxChars: MAX_OUTPUT_CHARS,
    env: {
      ...process.env,
      // A command leaves nothing behind it did not mean to write: no __pycache__ files, no index
      // refresh that could collide with a commit running in a worktree.
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONIOENCODING: "utf-8",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
      ...NO_CWD_LOOKUP,
    },
  });
  if (result.spawnError === "timeout") {
    throw new Error(`The ${what} did not finish within ${timeoutMs / 1000} seconds.`);
  }
  if (result.spawnError === "ENOENT") throw new Error(`Python was not found (${python}).`);
  if (result.spawnError || result.code !== 0) {
    throw new Error(failure(result.stderr || result.stdout) || `The ${what} failed.`);
  }
  return result.stdout;
}

export interface SwStatusReader {
  /** `board`: someone is looking at the board, so the next read may start sooner. */
  read(projectPath: string, board?: boolean): SwSnapshot;
}

export interface SwStatusPeek {
  /** What is held now, without starting a read. */
  known(projectPath: string): SwSnapshot;
}

export interface SwStatusFreshness {
  /** True while a snapshot is served that is from before the server start or older than a failed read. */
  kept(projectPath: string): boolean;
}

export interface SwStatusListener {
  /** Told after each good read of a project. */
  onRead(listener: (projectPath: string, status: SwStatus) => void): void;
}

export interface SwStatusRefresher {
  /** Reads again now, whatever the pause says (e.g. after a write through `sw`); resolves when that read finished. */
  refresh(projectPath: string): Promise<void>;
}

export interface SwStatusAdder {
  /**
   * Puts one change, read on its own, into the snapshot and reads the project again. A full read that
   * started before this call cannot take it out.
   */
  add(projectPath: string, change: SwChange): void;
}

export interface SwStatusPrimer {
  /**
   * Starts a read before anyone asks, e.g. at server start. It waits its turn
   * however long that takes, as long as `wanted` still says so.
   */
  prime(projectPath: string, wanted: () => boolean): void;
  /** The project left 2.0, moved or was removed: a queued read of it must not run. */
  forget(projectPath: string): void;
}

/**
 * Reads run one after another across projects. The pause before the next read of
 * a project is at least as long as the last one took, and longer (three times,
 * at least a minute) when the board is not the one asking.
 */
export function createSwStatusReader(
  opts: { run?: SwRun; now?: () => number; pauseMs?: number; store?: SwKeptStore } = {},
): SwStatusReader & SwStatusPrimer & SwStatusRefresher & SwStatusFreshness & SwStatusAdder & SwStatusListener & SwStatusPeek {
  const listeners: Array<(projectPath: string, status: SwStatus) => void> = [];
  const run = opts.run ?? ((cwd: string) => runSwStatus(cwd));
  const now = opts.now ?? Date.now;
  const pauseMs = opts.pauseMs ?? SW_STATUS_PAUSE_MS;
  // `running` covers a queued read as well as an executing one.
  type Entry = SwSnapshot & {
    running: boolean;
    finishedAt: number | null;
    took: number;
    askedAt: number;
    wanted?: () => boolean;
    added?: { at: number; change: SwChange }[];
    forgotten?: boolean;
    fromDisk?: boolean;
  };
  const withAdded = (status: SwStatus, added: SwChange[]): SwStatus => ({
    ...status,
    changes: [...status.changes.filter((c) => !added.some((a) => a.id === c.id)), ...added],
  });
  const entries = new Map<string, Entry>();
  let queue: Promise<unknown> = Promise.resolve();

  const entryFor = (projectPath: string): Entry => {
    let entry = entries.get(projectPath);
    if (!entry) {
      entry = { status: null, error: null, running: false, finishedAt: null, took: 0, askedAt: -Infinity };
      // Shown until the first read of this server ends; `finishedAt` stays null, so that read is due at once.
      const kept = opts.store?.load(projectPath, SW_STATUS_KEPT_AS);
      if (kept) {
        try {
          entry.status = checkSwStatus(JSON.parse(kept.output));
          entry.readAt = kept.readAt;
          entry.fromDisk = true;
        } catch {
          // Another schema version or shape: as if nothing was kept.
        }
      }
      entries.set(projectPath, entry);
    }
    return entry;
  };
  const stillWanted = (current: Entry, at: number): boolean => {
    const { wanted } = current;
    current.wanted = undefined;
    try {
      // A primed read waits for its turn; any other one needs a recent reader.
      return at - current.askedAt <= SW_STATUS_WANTED_MS || (wanted?.() ?? false);
    } catch {
      return false;
    }
  };
  const due = (current: Entry, board: boolean): boolean => {
    if (current.finishedAt === null) return true;
    const pause = board ? Math.max(pauseMs, current.took) : Math.max(SW_STATUS_TTL_MS, 3 * current.took);
    return now() >= current.finishedAt + pause;
  };
  const schedule = (projectPath: string, current: Entry, forced = false): Promise<unknown> => {
    current.running = true;
    queue = queue.then(async () => {
      const started = now();
      if (current.forgotten || (!forced && !stillWanted(current, started))) {
        current.running = false;
        return;
      }
      try {
        const read = parseSwStatus(await run(projectPath));
        current.added = current.added?.filter((a) => a.at > started);
        current.status = current.added?.length ? withAdded(read, current.added.map((a) => a.change)) : read;
        current.error = null;
        current.fromDisk = false;
        current.readAt = new Date(started).toISOString();
      } catch (err) {
        current.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
      }
      current.running = false;
      current.finishedAt = now();
      current.took = current.finishedAt - started;
      // After the bookkeeping, so a slow disk neither lengthens `took` nor the pause; still in the queue, so
      // two saves of one project keep their order.
      if (current.forgotten || current.error || !current.status || !current.readAt) return;
      for (const listener of listeners) listener(projectPath, current.status);
      await opts.store?.save(projectPath, SW_STATUS_KEPT_AS, JSON.stringify(current.status), current.readAt);
      // Forgotten while it was written.
      if (current.forgotten) await opts.store?.remove(projectPath);
    });
    return queue;
  };

  const snapshotOf = ({ status, error, readAt }: Entry): SwSnapshot => ({ status, error, ...(readAt ? { readAt } : {}) });

  return {
    known: (projectPath) => snapshotOf(entryFor(projectPath)),
    read(projectPath, board = false) {
      const current = entryFor(projectPath);
      current.askedAt = now();
      if (!current.running && due(current, board)) schedule(projectPath, current);
      return snapshotOf(current);
    },
    async refresh(projectPath) {
      const current = entryFor(projectPath);
      current.askedAt = now();
      // Queued behind a running read on purpose: that one may have started before the write.
      await schedule(projectPath, current, true);
    },
    add(projectPath, change) {
      const current = entryFor(projectPath);
      (current.added ??= []).push({ at: now(), change });
      if (current.status) current.status = withAdded(current.status, [change]);
      current.askedAt = now();
      void schedule(projectPath, current, true);
    },
    prime(projectPath, wanted) {
      const current = entryFor(projectPath);
      current.wanted = wanted;
      if (!current.running) schedule(projectPath, current);
    },
    onRead(listener) {
      listeners.push(listener);
    },
    kept(projectPath) {
      const current = entryFor(projectPath);
      return current.status !== null && (current.fromDisk === true || current.error !== null);
    },
    forget(projectPath) {
      const current = entries.get(projectPath);
      if (current) current.forgotten = true;
      entries.delete(projectPath);
      void opts.store?.remove(projectPath);
    },
  };
}

let shared: ReturnType<typeof createSwStatusReader> | null = null;

/** One cache for every endpoint of this server. */
export function getSharedSwStatusReader(): ReturnType<typeof createSwStatusReader> {
  shared ??= createSwStatusReader({ store: createSwKeptStore() });
  return shared;
}
