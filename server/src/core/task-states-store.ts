/*
 * task-states-store.ts — persistence for the global Task-state list.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * One JSON file in the webui registry dir (`${registryDir}/task-states.json`),
 * beside `sdk-sessions.json` — never in a repo (DO-NOT #33):
 *   { "schemaVersion": 1, "custom": [ { id, label, color, column: null }, … ] }
 *
 * A MISSING file means "fresh install" → the seeded defaults are served and
 * nothing is written until the user saves. An existing file is authoritative
 * (the user may have deleted every default). Reads are lock-free + tolerant; a
 * torn/corrupt file degrades to the defaults. Writes are a locked
 * read-modify-write via the shared `.weblock` lock (multi-writer rule,
 * DO-NOT #6). Builtins are never stored — they are injected on read.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getConfig } from "../config.js";
import { createTriageLock } from "./triage-lock.js";
import {
  DEFAULT_CUSTOM_TASK_STATES,
  normalizeCustomTaskStates,
  withBuiltins,
  type TaskStateDef,
} from "./task-states.js";

const SCHEMA_VERSION = 1 as const;

export interface TaskStatesApi {
  list(): TaskStateDef[];
  /** Replace the custom list. Resolves the validation error instead of throwing. */
  replaceCustom(input: unknown): Promise<{ ok: true; states: TaskStateDef[] } | { ok: false; error: string }>;
}

export class TaskStatesStore implements TaskStatesApi {
  constructor(
    private readonly filePath: string,
    private readonly lock?: (p: string) => Promise<() => Promise<void>>,
  ) {}

  list(): TaskStateDef[] {
    return withBuiltins(this.readCustom());
  }

  async replaceCustom(input: unknown) {
    const norm = normalizeCustomTaskStates(input);
    if (!norm.ok) return norm;
    const dir = path.dirname(this.filePath);
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(this.filePath, "", { flag: "wx" }); // create-if-absent, atomically (no check-then-write)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    let release: (() => Promise<void>) | null = null;
    try {
      release = this.lock ? await this.lock(this.filePath) : null;
    } catch {
      return { ok: false as const, error: "locked" }; // another writer holds it → caller maps to 409
    }
    try {
      // temp + rename: a lock-free reader never sees a truncated file (it would
      // read it as "corrupt" and silently fall back to the defaults).
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      const body = JSON.stringify({ schemaVersion: SCHEMA_VERSION, custom: norm.value }, null, 2);
      writeFileSync(tmp, body);
      try {
        renameSync(tmp, this.filePath);
      } catch {
        writeFileSync(this.filePath, body); // Windows: target briefly held open by a reader
      }
    } finally {
      if (release) await release();
    }
    return { ok: true as const, states: withBuiltins(norm.value) };
  }

  /** Tolerant read: missing/empty/corrupt → seeded defaults. */
  private readCustom(): TaskStateDef[] {
    try {
      const text = readFileSync(this.filePath, "utf-8");
      if (!text.trim()) return DEFAULT_CUSTOM_TASK_STATES.map((s) => ({ ...s }));
      const parsed = JSON.parse(text) as { custom?: unknown };
      const norm = normalizeCustomTaskStates(parsed.custom);
      return norm.ok ? norm.value : DEFAULT_CUSTOM_TASK_STATES.map((s) => ({ ...s }));
    } catch {
      return DEFAULT_CUSTOM_TASK_STATES.map((s) => ({ ...s }));
    }
  }
}

let defaultStore: TaskStatesStore | null = null;

/** Memoized store at `${registryDir}/task-states.json` with the `.weblock` lock. */
export function getDefaultTaskStatesStore(): TaskStatesStore {
  if (!defaultStore) {
    defaultStore = new TaskStatesStore(
      path.join(getConfig().registryDir, "task-states.json"),
      createTriageLock(),
    );
  }
  return defaultStore;
}
