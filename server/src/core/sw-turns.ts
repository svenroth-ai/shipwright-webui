/*
 * sw-turns.ts — what the author of a 2.0 change said in its last turns, for the chat frame:
 * `python -m sw turn-output <id> --after <n>` in the project folder. `read()` never waits: it answers from
 * memory and starts at most one read in the background, on the frame's own poll (no timer of its own):
 * while a run works, once when a frame opens and once after the run ended.
 *
 * Bound: one queue for all changes, so at most ONE turn-output process runs on this server, a change waits in
 * it at most once, and a queued read whose frame stopped asking is dropped. Kept in memory only: the last
 * entries of each change, and nothing of a change nobody asked about for a while.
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
const MAX_REASON = 300;
/** How an `sw` without the command answers: argparse's exit code and sentence. */
const UNKNOWN_COMMAND = /argument action: invalid choice: 'turn-output'/;

export interface SwTurnEntry {
  number: number;
  step: string;
  kind: "message" | "tool" | "other";
  /** A message's text. */
  text?: string;
  /** A tool's name, and what it was run on where `sw` says it. */
  tool?: string;
  target?: string;
  truncated?: boolean;
}

export interface SwTurns {
  entries: SwTurnEntry[];
  /** Why the latest read failed; null when it succeeded, none finished, or `sw` has no such command. */
  error: string | null;
}

export interface SwTurnReader {
  read(projectPath: string, changeId: string, running: boolean): SwTurns;
}

const word = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v.slice(0, MAX_TEXT) : undefined);

export function parseSwTurns(stdout: string, after: number): SwTurnEntry[] {
  const list = (JSON.parse(stdout) as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list)) throw new Error("The turn-output command printed a result that is not in the expected shape.");
  const entries: SwTurnEntry[] = [];
  for (const value of list) {
    const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
    const number = raw.number;
    const step = word(raw.step);
    if (typeof number !== "number" || !Number.isInteger(number) || !step) {
      throw new Error("The turn-output command printed an entry that is not in the expected shape.");
    }
    if (number <= after) continue;
    const text = typeof raw.text === "string" ? raw.text.slice(0, MAX_TEXT) : undefined;
    const tool = word(raw.tool);
    const cut = raw.truncated === true ? { truncated: true } : {};
    if (raw.kind === "message" && text) entries.push({ number, step, kind: "message", text, ...cut });
    else if (raw.kind === "tool" && tool) entries.push({ number, step, kind: "tool", tool, target: word(raw.target), ...cut });
    else entries.push({ number, step, kind: "other" }); // kept for its number only: a missing one is a gap
  }
  return entries;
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
  }
  const changes = new Map<string, Change>();
  /** Projects whose `sw` has no such command, until when that is not asked again. */
  const without = new Map<string, number>();
  let queue: Promise<unknown> = Promise.resolve();

  const sweep = (at: number) => {
    for (const [key, change] of changes) if (at - change.askedAt > SW_TURNS_DROPPED_MS && !change.queued) changes.delete(key);
  };

  const refresh = async (projectPath: string, changeId: string, change: Change) => {
    const wasRunning = change.running;
    const after = change.entries.at(-1)?.number ?? 0;
    const started = now();
    let last: CliChildSpawnResult | undefined;
    const watched: CliChildSpawnFn = async (...args) => (last = await spawn(...args));
    try {
      const args = ["-m", "sw", "turn-output", changeId, "--after", String(after)];
      const out = await runSw(projectPath, args, "turn-output command", watched, SW_TURNS_TIMEOUT_MS);
      change.entries = [...change.entries, ...parseSwTurns(out, after)].slice(-SW_TURNS_KEPT);
      change.error = null;
    } catch (err) {
      if (last?.code === 2 && UNKNOWN_COMMAND.test(last.stderr)) without.set(projectPath, now() + SW_TURNS_DROPPED_MS);
      else change.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
    }
    change.finishedAt = now();
    change.took = change.finishedAt - started;
    change.opened = false;
    if (!wasRunning) change.tail = false;
  };

  return {
    read(projectPath, changeId, running) {
      const at = now();
      sweep(at);
      if ((without.get(projectPath) ?? 0) > at) return { entries: [], error: null };
      const key = `${projectPath}\n${changeId}`;
      let change = changes.get(key);
      if (!change) {
        const oldest = [...changes].find(([, c]) => !c.queued)?.[0];
        if (changes.size >= MAX_CHANGES && oldest) changes.delete(oldest);
        change = { entries: [], error: null, askedAt: at, finishedAt: -Infinity, took: 0, queued: false, running, opened: true, tail: false };
        changes.set(key, change);
      }
      if (at - change.askedAt > SW_TURNS_CLOSED_MS) change.opened = true;
      change.askedAt = at;
      change.running = running;
      if (running) change.tail = true;
      const wanted = change.opened || change.tail;
      if (wanted && !change.queued && (!running || at >= change.finishedAt + Math.max(PAUSE_MS, change.took))) {
        change.queued = true;
        const current = change;
        queue = queue.then(async () => {
          if (now() - current.askedAt <= SW_TURNS_CLOSED_MS) await refresh(projectPath, changeId, current);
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
