/*
 * sw-status-reader.ts — the ONE way the WebUI reads a Shipwright 2.0 project:
 * `python -m sw status --json` in the project folder. The WebUI never reads
 * the files of Shipwright 2.0 itself; board, and later Inbox and Triage, take
 * what they need from this snapshot.
 *
 * The command takes many seconds on a large project, and the board polls
 * every few seconds, so `read()` never waits: it answers from the last result
 * and starts at most one refresh per project in the background.
 *
 * Fixed argument list, no shell, time limit. It runs code from the project
 * folder (and `sw` may itself call git and the code host), so callers only pass projects the operator set to 2.0.
 */

import { defaultCliChildSpawn, type CliChildSpawnFn } from "./cli-child-spawn.js";

export const SW_STATUS_SCHEMA_VERSION = 1;
export const SW_STATUS_ARGS: readonly string[] = ["-m", "sw", "status", "--json"];
export const SW_STATUS_TIMEOUT_MS = 180_000;
/** A queued read nobody asked about for this long is dropped, e.g. after a switch back to 1.0. */
export const SW_STATUS_WANTED_MS = 30_000;
/** Shortest pause after a finished read; a slower read is followed by a pause as long as itself. */
export const SW_STATUS_PAUSE_MS = 10_000;
/** How long the other `sw` readers (core/sw-documents.ts) keep a result. */
export const SW_STATUS_TTL_MS = 60_000;
const MAX_OUTPUT_CHARS = 32 * 1024 * 1024;
const MAX_REASON = 300;

export interface SwChange {
  id: string;
  intent: string | null;
  next_step: string | null;
  reason: string | null;
  stop: string | null;
  open_decisions: string[] | null;
  delivery: { status: string; date: string | null; revision: string | null } | null;
  unavailable: string | null;
}

export interface SwCampaignMember {
  id: string;
  intent: string;
  depends_on: string[];
  state: "delivered" | "under way" | "waits" | "can start now";
  stop: string | null;
  unavailable: string | null;
}

export interface SwCampaign {
  id: string;
  reason: string | null;
  changes: SwCampaignMember[];
}

export interface SwStatus {
  schema_version: number;
  changes: SwChange[];
  /** Open triage findings and unreadable records; checked entry by entry (core/sw-triage.ts). */
  open_findings?: unknown[];
  /** The day `due` was computed. */
  findings_evaluated_on?: string;
  campaigns?: SwCampaign[];
}

export interface SwSnapshot {
  /** Last successful result; kept when a later read fails. */
  status: SwStatus | null;
  /** Why the latest read failed; null when it succeeded or none finished. */
  error: string | null;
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

/** Runs one reading `sw` command in the project folder; `what` names it in the error sentence. */
export async function runSw(
  cwd: string,
  args: readonly string[],
  what: string,
  spawn: CliChildSpawnFn,
  timeoutMs: number,
): Promise<string> {
  const python = process.platform === "win32" ? "python" : "python3";
  const result = await spawn(python, [...args], {
    cwd,
    timeoutMs,
    maxChars: MAX_OUTPUT_CHARS,
    env: {
      ...process.env,
      // Reading must leave the project alone: no __pycache__ files, no index
      // refresh that could collide with a commit running in a worktree.
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONIOENCODING: "utf-8",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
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

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// The board renders these fields, so a wrong type is refused here and not in the browser.
const text = (v: unknown): boolean => v === null || v === undefined || typeof v === "string";
const texts = (...values: unknown[]): boolean => values.every(text);
const stringList = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === "string");
const isDelivery = (v: unknown): boolean =>
  v === null || v === undefined || (isObject(v) && texts(v.status, v.date, v.revision));
const isChange = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === "string" &&
  texts(v.intent, v.next_step, v.reason, v.stop, v.unavailable) &&
  (v.open_decisions === null || v.open_decisions === undefined || Array.isArray(v.open_decisions)) &&
  isDelivery(v.delivery);
const isMember = (v: unknown): boolean =>
  isObject(v) && typeof v.id === "string" && typeof v.intent === "string" && stringList(v.depends_on);
const isCampaign = (v: unknown): boolean =>
  isObject(v) && typeof v.id === "string" && Array.isArray(v.changes) && v.changes.every(isMember);

export function parseSwStatus(stdout: string): SwStatus {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error("The status command did not print JSON.");
  }
  const status = value as Partial<SwStatus> | null;
  if (status?.schema_version !== SW_STATUS_SCHEMA_VERSION) {
    throw new Error(
      `The status export has schema version ${String(status?.schema_version)}; this WebUI reads version ${SW_STATUS_SCHEMA_VERSION}.`,
    );
  }
  const campaigns: unknown = status.campaigns;
  if (
    !Array.isArray(status.changes) ||
    !status.changes.every(isChange) ||
    (campaigns !== undefined && !(Array.isArray(campaigns) && campaigns.every(isCampaign)))
  ) {
    throw new Error("The status export is not in the expected shape.");
  }
  return status as SwStatus;
}

export interface SwStatusReader {
  read(projectPath: string): SwSnapshot;
}

export interface SwStatusPrimer {
  /**
   * Starts a read before anyone asks, e.g. at server start. It waits its turn
   * however long that takes, as long as `wanted` still says so.
   */
  prime(projectPath: string, wanted: () => boolean): void;
}

/**
 * Reads run one after another across projects. The pause before the next read of
 * a project grows with how long the last one took.
 */
export function createSwStatusReader(
  opts: { run?: SwRun; now?: () => number; pauseMs?: number } = {},
): SwStatusReader & SwStatusPrimer {
  const run = opts.run ?? ((cwd: string) => runSwStatus(cwd));
  const now = opts.now ?? Date.now;
  const pauseMs = opts.pauseMs ?? SW_STATUS_PAUSE_MS;
  type Entry = SwSnapshot & { running: boolean; readAfter: number; askedAt: number; wanted?: () => boolean };
  const entries = new Map<string, Entry>();
  let queue: Promise<unknown> = Promise.resolve();

  const entryFor = (projectPath: string): Entry => {
    let entry = entries.get(projectPath);
    if (!entry) {
      entry = { status: null, error: null, running: false, readAfter: 0, askedAt: 0 };
      entries.set(projectPath, entry);
    }
    return entry;
  };
  const schedule = (projectPath: string, current: Entry): void => {
    if (current.running || now() < current.readAfter) return;
    current.running = true;
    queue = queue.then(async () => {
      const started = now();
      const wanted = current.wanted;
      current.wanted = undefined;
      // A primed read asks `wanted` alone; any other one needs a recent reader.
      if (!(wanted ? wanted() : started - current.askedAt <= SW_STATUS_WANTED_MS)) {
        current.running = false;
        return;
      }
      try {
        current.status = parseSwStatus(await run(projectPath));
        current.error = null;
      } catch (err) {
        current.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
      }
      current.running = false;
      current.readAfter = now() + Math.max(pauseMs, now() - started);
    });
  };

  return {
    read(projectPath) {
      const current = entryFor(projectPath);
      current.askedAt = now();
      schedule(projectPath, current);
      return { status: current.status, error: current.error };
    },
    prime(projectPath, wanted) {
      const current = entryFor(projectPath);
      current.readAfter = 0;
      if (current.running) return;
      current.wanted = wanted;
      schedule(projectPath, current);
    },
  };
}

let shared: (SwStatusReader & SwStatusPrimer) | null = null;

/** One cache for every endpoint of this server. */
export function getSharedSwStatusReader(): SwStatusReader & SwStatusPrimer {
  shared ??= createSwStatusReader();
  return shared;
}
