/*
 * sw-change-reader.ts — one Shipwright 2.0 change for its task page:
 * `python -m sw status <id> --json` in the project folder. The WebUI reads no
 * 2.0 file itself. Like the project snapshot, `read()` never waits: it answers
 * from the last result of that change and starts at most one refresh.
 */

import { defaultCliChildSpawn } from "./cli-child-spawn.js";
import { runSw, SW_STATUS_PAUSE_MS, SW_STATUS_SCHEMA_VERSION, SW_STATUS_TIMEOUT_MS } from "./sw-status-reader.js";

/** A delivered change hardly moves any more. */
export const SW_CHANGE_DELIVERED_PAUSE_MS = 5 * 60_000;
const MAX_ENTRIES = 100;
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
  /** "guided": a run does one step and hands back. */
  mode?: string | null;
  open_decisions?: string[] | null;
  /** Whether a loop works on the change now; null or absent: unknown. */
  run_active?: boolean | null;
  last_activity?: unknown;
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
}

export interface SwChangeReader {
  read(projectPath: string, changeId: string): SwChangeSnapshot;
  /** After a write: forget the change, so a read already running cannot pass for its new state. */
  expire(projectPath: string, changeId: string): void;
  /** After a write that was followed by a read: that read is the change's state; an older one in flight cannot replace it. */
  replace(projectPath: string, change: SwChangeDetail): void;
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
  opts: { run?: (cwd: string, changeId: string) => Promise<string>; now?: () => number } = {},
): SwChangeReader {
  const run =
    opts.run ??
    ((cwd: string, changeId: string) =>
      runSw(cwd, ["-m", "sw", "status", changeId, "--json"], "status command", defaultCliChildSpawn, SW_STATUS_TIMEOUT_MS));
  const now = opts.now ?? Date.now;
  type Entry = SwChangeSnapshot & { running: boolean; finishedAt: number | null; took: number };
  const entries = new Map<string, Entry>();

  const due = (entry: Entry): boolean => {
    if (entry.finishedAt === null) return true;
    const delivered = entry.change?.delivery?.status === "delivered" && !entry.error;
    const pause = delivered ? SW_CHANGE_DELIVERED_PAUSE_MS : Math.max(SW_STATUS_PAUSE_MS, entry.took);
    return now() >= entry.finishedAt + pause;
  };

  const refresh = async (projectPath: string, changeId: string, entry: Entry): Promise<void> => {
    const started = now();
    try {
      entry.change = parseSwChange(await run(projectPath, changeId), changeId);
      entry.error = null;
    } catch (err) {
      entry.error = (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON);
    }
    entry.running = false;
    entry.finishedAt = now();
    entry.took = entry.finishedAt - started;
  };

  return {
    expire(projectPath, changeId) {
      entries.delete(`${projectPath}\n${changeId}`);
    },
    replace(projectPath, change) {
      entries.set(`${projectPath}\n${change.id}`, { change, error: null, running: false, finishedAt: now(), took: 0 });
    },
    read(projectPath, changeId) {
      const key = `${projectPath}\n${changeId}`;
      let entry = entries.get(key);
      if (!entry) {
        const oldest = [...entries].find(([, e]) => !e.running)?.[0];
        if (entries.size >= MAX_ENTRIES && oldest) entries.delete(oldest);
        entry = { change: null, error: null, running: false, finishedAt: null, took: 0 };
        entries.set(key, entry);
      }
      if (!entry.running && due(entry)) {
        entry.running = true;
        void refresh(projectPath, changeId, entry);
      }
      return { change: entry.change, error: entry.error };
    },
  };
}

let shared: SwChangeReader | null = null;

export function getSharedSwChangeReader(): SwChangeReader {
  shared ??= createSwChangeReader();
  return shared;
}
