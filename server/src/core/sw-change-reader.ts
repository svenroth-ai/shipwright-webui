/*
 * sw-change-reader.ts — one Shipwright 2.0 change for its task page:
 * `python -m sw status <id> --json` in the project folder. The WebUI reads no
 * 2.0 file itself. Like the project snapshot, `read()` never waits: it answers
 * from the last result of that change and starts at most one refresh.
 */

import path from "node:path";

import { defaultCliChildSpawn } from "./cli-child-spawn.js";
import { centralDataRoot } from "./project-data-dir.js";
import { createSwKeptStore, type SwKeptStore } from "./sw-kept-store.js";
import { runSw, SW_STATUS_PAUSE_MS, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS } from "./sw-status-reader.js";

/** A delivered change hardly moves any more. */
export const SW_CHANGE_DELIVERED_PAUSE_MS = 5 * 60_000;
const MAX_ENTRIES = 100;
/** Following a change: the pause between two reads, and when following is given up. */
export const SW_FOLLOW_GAP_MS = 500;
export const SW_FOLLOW_MAX_MS = 60_000;
const MAX_REASON = 300;

export interface SwStep {
  time?: string;
  step?: string;
  result?: unknown;
  reason?: unknown;
  finding?: unknown;
  findings?: unknown;
  duration_s?: unknown;
  /** A review step: its verdict and the model that gave it. */
  verdict?: unknown;
  model?: unknown;
}

export interface SwReviewRecord {
  step?: string;
  verdict?: string | null;
  findings?: Array<{ blocking?: boolean; text?: string }> | null;
  reviewer_model?: string | null;
  checked_revision?: string | null;
  /** The equivalence review answers per criterion instead of one verdict. */
  verdicts?: Record<string, unknown> | null;
}

export interface SwChangeDetail {
  schema_version: number;
  id: string;
  intent?: string | null;
  next_step?: string | null;
  /** Identifier of the open stop; null without one, absent from an older core. */
  stop_id?: string | null;
  /** "guided": a run does one step and hands back. */
  mode?: string | null;
  open_decisions?: string[] | null;
  /** Whether a loop works on the change now; null or absent: unknown. */
  run_active?: boolean | null;
  /** The owner client, its session once a turn created it, and the change's working copy. */
  client?: string | null;
  session_id?: string | null;
  worktree?: string | null;
  last_activity?: unknown;
  /** The operator's messages no author turn has taken yet, in order (core/sw-waiting.ts reads it). */
  waiting_messages?: unknown;
  reason?: string | null;
  delivery?: { status?: string; date?: string | null; pull_request?: string | null; pull_request_url?: string | null; revision?: string | null } | null;
  planned_impact?: Record<string, unknown> | null;
  observed_impact?: string[] | null;
  unavailable?: string | null;
  question?: { question?: string | null; answer_kind?: string | null; unavailable?: string | null } | null;
  confirmation?: { question?: string | null; answer?: string | null; proposal?: unknown; unavailable?: string | null } | null;
  steps?: SwStep[];
  reviews?: SwReviewRecord[];
  detail_diagnostics?: unknown[];
}

export interface SwChangeSnapshot {
  /** Last successful result; kept when a later read fails. */
  change: SwChangeDetail | null;
  /** Why the latest read failed; null when it succeeded or none finished. */
  error: string | null;
  /** When the read that gave `change` began; absent for what was kept from before the start. */
  readAt?: number;
}

export interface SwChangeReader {
  read(projectPath: string, changeId: string): SwChangeSnapshot;
  /** After a write: forget the change, so a read already running cannot pass for its new state. */
  expire(projectPath: string, changeId: string): void;
  /** After a write that was followed by a read: that read is the change's state; an older one in flight cannot replace it. */
  replace(projectPath: string, change: SwChangeDetail): void;
  /**
   * While a run is ending or starting: reads the change at once and again, whatever the pause between ordinary reads
   * says, until `until` accepts a read or `SW_FOLLOW_MAX_MS` passed. The pause after a read is at least
   * `SW_FOLLOW_GAP_MS` and at least as long as that read took. Never waits.
   */
  follow?(projectPath: string, changeId: string, until: (change: SwChangeDetail) => boolean): void;
  /**
   * For a caller that waits for the change as it is from now on: a read already running may be from before its
   * write, so it is waited out, then one is started (or one another caller started meanwhile is joined). Rejects
   * with why the read failed. `run`: how this read is made.
   */
  readFresh?(projectPath: string, changeId: string, run?: (cwd: string, changeId: string) => Promise<string>): Promise<SwChangeDetail>;
  /** "Read again": starts a read whatever the pause, or joins the one running. Never waits. */
  readNow?(projectPath: string, changeId: string): void;
  /** Whether a read that was asked for runs, or why it failed; both empty once a read succeeded. */
  asked?(projectPath: string, changeId: string): { reading: boolean; error: string | null };
  /** What is held for the change, without starting a read. */
  peek(projectPath: string, changeId: string): SwChangeDetail | null;
  /** Served unconfirmed: kept from before the start, or older than a read that failed. */
  kept(projectPath: string, changeId: string): boolean;
  /** Drops what is kept of every other change of the project: it is delivered or gone. */
  keepOnly(projectPath: string, changeIds: ReadonlySet<string>): void;
  /** The project was removed or set back to 1.0: nothing of it stays. */
  forget(projectPath: string): void;
}

const isRecord = (v: unknown): boolean => typeof v === "object" && v !== null && !Array.isArray(v);
const isList = (v: unknown): boolean => v === undefined || v === null || (Array.isArray(v) && v.every(isRecord));

export function parseSwChange(stdout: string, changeId: string): SwChangeDetail {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error("The status command did not print JSON.");
  }
  const change = value as Partial<SwChangeDetail> | null;
  if (change?.schema_version !== SW_STATUS_SCHEMA_VERSION) {
    throw new Error(
      `The status export has schema version ${String(change?.schema_version)}; this WebUI reads version ${SW_STATUS_SCHEMA_VERSION}.`,
    );
  }
  if (change.id !== changeId || !isList(change.steps) || !isList(change.reviews)) {
    throw new Error("The status export is not in the expected shape.");
  }
  return change as SwChangeDetail;
}

export function createSwChangeReader(
  opts: { run?: (cwd: string, changeId: string) => Promise<string>; now?: () => number; store?: SwKeptStore } = {},
): SwChangeReader {
  const run =
    opts.run ??
    ((cwd: string, changeId: string) =>
      runSw(cwd, ["-m", "sw", "status", changeId, "--json"], "status command", defaultCliChildSpawn, SW_STATUS_TIMEOUT_MS));
  const now = opts.now ?? Date.now;
  type Entry = SwChangeSnapshot & {
    running: boolean; finishedAt: number | null; took: number; fromDisk?: boolean; asked?: boolean;
    /** The read on its way. */
    pending?: Promise<void>;
  };
  /** The newest `follow` of a change; an older one ends. */
  const following = new Map<string, symbol>();
  const entries = new Map<string, Entry>();
  /** The read of a change on its way, also one whose entry was dropped: never two at once. */
  const inflight = new Map<string, Promise<void>>();
  /** Written over since it was kept: what is on disk is not shown again. */
  const outdated = new Set<string>();
  const keptAs = (changeId: string) => ["status", changeId, "--json"];
  const keep = async (projectPath: string, changeId: string, entry: Entry): Promise<void> => {
    const key = `${projectPath}\n${changeId}`;
    if (!opts.store || entries.get(key) !== entry || !entry.change) return;
    // A delivered change asks nothing any more.
    if (entry.change.delivery?.status === "delivered") {
      await opts.store.prune(projectPath, (args) => args[1] === changeId);
      return;
    }
    await opts.store.save(projectPath, keptAs(changeId), JSON.stringify(entry.change), new Date(now()).toISOString());
    outdated.delete(key);
    // Forgotten while it was written.
    if (!entries.has(key)) await opts.store.prune(projectPath, (args) => args[1] === changeId);
  };
  const entryFor = (projectPath: string, changeId: string): Entry => {
    const key = `${projectPath}\n${changeId}`;
    let entry = entries.get(key);
    if (entry) return entry;
    const oldest = [...entries].find(([, e]) => !e.running)?.[0];
    if (entries.size >= MAX_ENTRIES && oldest) entries.delete(oldest);
    entry = { change: null, error: null, running: false, finishedAt: null, took: 0 };
    // Shown until the first read of this server ends; `finishedAt` stays null, so that read is due at once.
    const kept = outdated.has(key) ? null : opts.store?.load(projectPath, keptAs(changeId));
    if (kept) {
      try {
        entry.change = parseSwChange(kept.output, changeId);
        entry.fromDisk = true;
      } catch {
        // Another schema version or shape: as if nothing was kept.
      }
    }
    entries.set(key, entry);
    return entry;
  };

  const due = (entry: Entry): boolean => {
    if (entry.finishedAt === null) return true;
    const delivered = entry.change?.delivery?.status === "delivered" && !entry.error;
    const pause = delivered ? SW_CHANGE_DELIVERED_PAUSE_MS : Math.max(SW_STATUS_PAUSE_MS, entry.took);
    return now() >= entry.finishedAt + pause;
  };

  const refresh = async (projectPath: string, changeId: string, entry: Entry, reading = run): Promise<void> => {
    const started = now();
    try {
      entry.change = parseSwChange(await reading(projectPath, changeId), changeId);
      entry.readAt = started;
      entry.error = null;
      entry.fromDisk = false;
    } catch (err) {
      entry.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
    }
    entry.running = false;
    if (!entry.error) entry.asked = false;
    entry.finishedAt = now();
    entry.took = entry.finishedAt - started;
    if (!entry.error) await keep(projectPath, changeId, entry);
  };
  const start = (projectPath: string, changeId: string, entry: Entry, reading = run): Promise<void> => {
    const key = `${projectPath}\n${changeId}`;
    entry.running = true;
    const go = () => refresh(projectPath, changeId, entry, reading);
    // Behind a read that was abandoned (`expire`, `replace`) and still runs.
    const before = inflight.get(key);
    const mine = before ? before.then(go, go) : go();
    inflight.set(key, mine);
    const done = () => void (inflight.get(key) === mine && inflight.delete(key));
    void mine.then(done, done);
    return (entry.pending = mine);
  };

  return {
    follow(projectPath, changeId, until) {
      const key = `${projectPath}\n${changeId}`;
      const mine = Symbol();
      following.set(key, mine);
      const deadline = now() + SW_FOLLOW_MAX_MS;
      const again = async (): Promise<void> => {
        if (following.get(key) !== mine) return;
        if (now() >= deadline) return void following.delete(key);
        const entry = entryFor(projectPath, changeId);
        await (entry.running ? entry.pending : start(projectPath, changeId, entry));
        if (following.get(key) !== mine) return;
        const held = entries.get(key);
        if (held?.change && !held.error && until(held.change)) following.delete(key);
        else setTimeout(() => void again(), Math.max(SW_FOLLOW_GAP_MS, entry.took)).unref?.();
      };
      void again();
    },
    async readFresh(projectPath, changeId, reading) {
      const earlier = entryFor(projectPath, changeId);
      if (earlier.running) await earlier.pending;
      const entry = entryFor(projectPath, changeId);
      await (entry.running ? entry.pending : start(projectPath, changeId, entry, reading));
      if (entry.error || !entry.change) throw new Error(entry.error ?? "The status command gave no change.");
      return entry.change;
    },
    expire(projectPath, changeId) {
      const key = `${projectPath}\n${changeId}`;
      entries.delete(key);
      outdated.add(key);
    },
    replace(projectPath, change) {
      const entry = { change, error: null, running: false, finishedAt: now(), took: 0, readAt: now() };
      entries.set(`${projectPath}\n${change.id}`, entry);
      void keep(projectPath, change.id, entry);
    },
    readNow(projectPath, changeId) {
      const entry = entryFor(projectPath, changeId);
      entry.asked = true;
      if (entry.running) return; // the read that is on its way is the one
      void start(projectPath, changeId, entry);
    },
    asked(projectPath, changeId) {
      const entry = entries.get(`${projectPath}\n${changeId}`);
      if (!entry?.asked) return { reading: false, error: null };
      return { reading: entry.running, error: entry.running ? null : entry.error };
    },
    peek: (projectPath, changeId) => entryFor(projectPath, changeId).change,
    kept(projectPath, changeId) {
      const entry = entries.get(`${projectPath}\n${changeId}`);
      return Boolean(entry?.change && (entry.fromDisk || entry.error));
    },
    keepOnly(projectPath, changeIds) {
      void opts.store?.prune(projectPath, (args) => !changeIds.has(args[1]));
    },
    forget(projectPath) {
      for (const key of [...entries.keys()]) if (key.startsWith(`${projectPath}\n`)) entries.delete(key);
      for (const key of [...following.keys()]) if (key.startsWith(`${projectPath}\n`)) following.delete(key);
      void opts.store?.remove(projectPath);
    },
    read(projectPath, changeId) {
      const entry = entryFor(projectPath, changeId);
      if (!entry.running && due(entry)) void start(projectPath, changeId, entry);
      return { change: entry.change, error: entry.error, ...(entry.readAt !== undefined ? { readAt: entry.readAt } : {}) };
    },
  };
}

let shared: SwChangeReader | null = null;

export function getSharedSwChangeReader(): SwChangeReader {
  // A folder of its own: the status and document reads prune theirs by their own lists.
  shared ??= createSwChangeReader({ store: createSwKeptStore(path.join(centralDataRoot(), "sw-kept-changes")) });
  return shared;
}
