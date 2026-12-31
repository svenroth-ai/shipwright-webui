/*
 * sw-turns.ts — what the author of a 2.0 change said in its last turns, for the chat frame:
 * `python -m sw turn-output <id> --after <n>` in the project folder. `read()` never waits: it answers from
 * memory and starts at most one read in the background, on the frame's own poll (no timer of its own):
 * while a run works, once when a frame opens and once after the run ended.
 *
 * Bound: one queue for all changes, so at most ONE turn-output process runs on this server, a change waits in
 * it at most once, and a queued read whose frame stopped asking is dropped. Kept in memory only: the last
 * entries of each change, nothing of a change nobody asked about for a while, nothing of a project that left 2.0.
 *
 * Each read asks from one before the newest entry held, so that entry comes back: a snapshot that no longer
 * has it (deleted, or the repository cloned again) is seen, and the change starts over.
 */

import { defaultCliChildSpawn, type CliChildSpawnFn, type CliChildSpawnResult } from "./cli-child-spawn.js";
import { runSw } from "./sw-status-reader.js";

export const SW_TURNS_KEPT = 200;
export const SW_TURNS_TIMEOUT_MS = 15_000;
/** No ask for this long: the frame was closed, the next ask opens it again. */
export const SW_TURNS_CLOSED_MS = 30_000;
export const SW_TURNS_DROPPED_MS = 10 * 60_000;
const PAUSE_MS = 2_000;
const MAX_CHANGES = 50;
const MAX_TEXT = 8 * 1024;
/** `sw message` takes no more, so a message of the operator is never cut here. */
const MAX_OPERATOR_TEXT = 64 * 1024;
const MAX_REASON = 300;
/** How an `sw` without the command answers: argparse's exit code and sentence. */
const UNKNOWN_COMMAND = /argument action: invalid choice: 'turn-output'/;

export interface SwTurnEntry {
  number: number;
  step: string;
  /** "operator_message": the operator's own, handed to the author's turn. */
  kind: "message" | "operator_message" | "tool" | "other";
  /** A message's text; absent for an operator message whose text is not on this machine. */
  text?: string;
  /** A tool's name, and what it was run on where `sw` says it. */
  tool?: string;
  target?: string;
  truncated?: boolean;
  /** Tool steps that follow one another: the number of the first of them, also once it left the window. */
  group?: number;
}

export interface SwTurns {
  entries: SwTurnEntry[];
  /** Why the latest read failed; null when it succeeded, none finished, or `sw` has no such command. */
  error: string | null;
}

export interface SwTurnReader {
  /** `activity`: the change's last activity as the status read says it. */
  read(projectPath: string, changeId: string, running: boolean, activity?: unknown): SwTurns;
  /** The project was removed or set back to 1.0: nothing of it is kept or read. */
  forget(projectPath: string): void;
}

const word = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v.slice(0, MAX_TEXT) : undefined);

export function parseSwTurns(stdout: string, after: number): SwTurnEntry[] {
  const list = (JSON.parse(stdout) as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list)) throw new Error("The turn-output command printed a result that is not in the expected shape.");
  const entries: SwTurnEntry[] = [];
  let previous = -Infinity;
  for (const value of list) {
    const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
    const number = raw.number;
    const step = word(raw.step);
    if (typeof number !== "number" || !Number.isInteger(number) || !step) {
      throw new Error("The turn-output command printed an entry that is not in the expected shape.");
    }
    if (number <= previous) throw new Error("The turn-output command printed entries that are not in order.");
    previous = number;
    if (number <= after) continue;
    const text = typeof raw.text === "string" ? raw.text.slice(0, MAX_TEXT) : undefined;
    const tool = word(raw.tool);
    const cut = raw.truncated === true ? { truncated: true } : {};
    if (raw.kind === "operator_message") {
      const own = raw.available === true && typeof raw.text === "string" ? { text: raw.text.slice(0, MAX_OPERATOR_TEXT) } : {};
      entries.push({ number, step, kind: "operator_message", ...own });
    } else if (raw.kind === "message" && text) entries.push({ number, step, kind: "message", text, ...cut });
    else if (raw.kind === "tool" && tool) entries.push({ number, step, kind: "tool", tool, target: word(raw.target), ...cut });
    else entries.push({ number, step, kind: "other" }); // kept for its number only: a missing one is a gap
  }
  return entries;
}

/** Every entry turn-output holds, read now and kept nowhere. */
export async function readSwTurnsNow(projectPath: string, changeId: string, spawn: CliChildSpawnFn = defaultCliChildSpawn): Promise<SwTurnEntry[]> {
  const args = ["-m", "sw", "turn-output", changeId, "--after", "0"];
  return parseSwTurns(await runSw(projectPath, args, "turn-output command", spawn, SW_TURNS_TIMEOUT_MS), 0);
}

/** `read` behind `held`, each tool step with the number that names its group. */
function appended(held: SwTurnEntry[], read: SwTurnEntry[]): SwTurnEntry[] {
  const all = [...held];
  let shown = [...held].reverse().find((e) => e.kind !== "other");
  for (const entry of read) {
    const contiguous = all.at(-1)?.number === entry.number - 1;
    if (entry.kind === "tool") {
      entry.group = contiguous && shown?.kind === "tool" && shown.step === entry.step ? shown.group : entry.number;
    }
    if (!contiguous) shown = undefined;
    if (entry.kind !== "other") shown = entry;
    all.push(entry);
  }
  return all.slice(-SW_TURNS_KEPT);
}

export function createSwTurnReader(opts: { spawn?: CliChildSpawnFn; now?: () => number } = {}): SwTurnReader {
  const spawn = opts.spawn ?? defaultCliChildSpawn;
  const now = opts.now ?? Date.now;
  interface Change {
    entries: SwTurnEntry[];
    error: string | null;
    askedAt: number;
    finishedAt: number;
    took: number;
    queued: boolean;
    running: boolean;
    /** A frame opened and nothing was read for it yet. */
    opened: boolean;
    /** A run worked since the last read that started without one. */
    tail: boolean;
    /** The latest activity a status read showed, and the one the last read was made for. */
    activity: number;
    readActivity: number;
  }
  const changes = new Map<string, Change>();
  /** Projects whose `sw` has no such command, until when that is not asked again. */
  const without = new Map<string, number>();
  let queue: Promise<unknown> = Promise.resolve();

  const sweep = (at: number) => {
    for (const [key, change] of changes) if (at - change.askedAt > SW_TURNS_DROPPED_MS && !change.queued) changes.delete(key);
  };

  /** `opened`, `tail` and the activity are settled by a read that succeeded: a failed one is made again. */
  const refresh = async (projectPath: string, changeId: string, change: Change) => {
    const wasRunning = change.running;
    const activity = change.activity;
    const mine = change.entries.at(-1);
    const after = Math.max(0, (mine?.number ?? 0) - 1); // one before the newest, which then comes back
    const started = now();
    let last: CliChildSpawnResult | undefined;
    const watched: CliChildSpawnFn = async (...args) => (last = await spawn(...args));
    try {
      const args = ["-m", "sw", "turn-output", changeId, "--after", String(after)];
      const out = await runSw(projectPath, args, "turn-output command", watched, SW_TURNS_TIMEOUT_MS);
      const read = parseSwTurns(out, after);
      const again = read[0]?.number === mine?.number ? read.shift() : undefined;
      // Our newest entry is gone, or another one has its number: what is held belongs to a snapshot that is no more.
      const gone = mine && (again ? again.text !== mine.text || again.tool !== mine.tool || again.step !== mine.step : read.length === 0);
      change.error = null;
      if (gone) {
        change.entries = [];
        change.opened = true; // read again, from the start
      } else {
        change.entries = appended(change.entries, read);
        change.opened = false;
        change.readActivity = activity;
        if (!wasRunning) change.tail = false;
      }
    } catch (err) {
      if (last?.code === 2 && UNKNOWN_COMMAND.test(last.stderr)) without.set(projectPath, now() + SW_TURNS_DROPPED_MS);
      else change.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
    }
    change.finishedAt = now();
    change.took = change.finishedAt - started;
  };

  return {
    forget(projectPath) {
      without.delete(projectPath);
      for (const key of changes.keys()) if (key.startsWith(`${projectPath}\n`)) changes.delete(key);
    },
    read(projectPath, changeId, running, activity) {
      const at = now();
      sweep(at);
      if ((without.get(projectPath) ?? 0) > at) return { entries: [], error: null };
      const key = `${projectPath}\n${changeId}`;
      let change = changes.get(key);
      if (!change) {
        const oldest = [...changes].find(([, c]) => !c.queued)?.[0];
        if (changes.size >= MAX_CHANGES && oldest) changes.delete(oldest);
        change = { entries: [], error: null, askedAt: at, finishedAt: -Infinity, took: 0, queued: false, running, opened: true, tail: false, activity: 0, readActivity: 0 };
        changes.set(key, change);
      }
      if (at - change.askedAt > SW_TURNS_CLOSED_MS) change.opened = true;
      change.askedAt = at;
      change.running = running;
      const seen = typeof activity === "string" ? Date.parse(activity) : Number.NaN;
      if (Number.isFinite(seen)) change.activity = seen;
      if (running) change.tail = true;
      // A newer activity: a run may have started and ended between two status reads.
      const wanted = change.opened || change.tail || change.activity > change.readActivity;
      const paused = at < change.finishedAt + Math.max(PAUSE_MS, change.took);
      // Only the first read after a run, or on opening, does not wait; a failed one does before it is made again.
      if (wanted && !change.queued && !(paused && (running || change.error !== null))) {
        change.queued = true;
        const current = change;
        queue = queue.then(async () => {
          if (changes.get(key) === current && now() - current.askedAt <= SW_TURNS_CLOSED_MS) await refresh(projectPath, changeId, current);
          current.queued = false;
        });
      }
      return { entries: change.entries, error: change.error };
    },
  };
}

let shared: SwTurnReader | null = null;

export function getSharedSwTurnReader(): SwTurnReader {
  shared ??= createSwTurnReader();
  return shared;
}
