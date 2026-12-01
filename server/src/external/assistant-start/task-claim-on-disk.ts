/*
 * task-claim-on-disk.ts — the claim fields of a task as they are on disk
 * (assistant-sessions WU 4A1, plan review HIGH).
 *
 * The pty create gate is synchronous and runs inside the WS upgrade factory,
 * where no await is allowed. The store's in-memory row is stale by design: a
 * claim Leadwright's daemon writes into `sdk-sessions.json` reaches memory
 * only on the next refresh (see external/launch/routes.ts). Without this
 * reader the gate would see an unclaimed task and let a plain shell be
 * created for a task an assistant has just claimed.
 *
 * Read synchronously, parsed once per file version (size + mtime), so an
 * attach costs a stat while nothing changed. Only the three fields the
 * classification needs are kept. A read is tried twice (Leadwright replaces
 * the file by rename; Windows can answer EPERM/EBUSY for a moment). A file
 * that still cannot be read or parsed yields `undefined`; the gate then
 * refuses a shell while Leadwright is set up (doubt review: fail closed).
 */
import { readFileSync as realReadFileSync, statSync as realStatSync } from "node:fs";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";

export type TaskClaimFields = Pick<ExternalTask, "claimedBy" | "leadTaskKind">;

export interface TaskClaimDiskDeps {
  statSync?: (p: string) => { size: number; mtimeMs: number };
  readFileSync?: (p: string, enc: "utf8") => string;
}

/** Returns a reader: taskId -> its claim fields on disk, `null` when the task is not on disk, `undefined` when the file is unusable. */
export function createTaskClaimOnDisk(file: string, deps: TaskClaimDiskDeps = {}): (taskId: string) => TaskClaimFields | null | undefined {
  const stat = deps.statSync ?? realStatSync;
  const read = deps.readFileSync ?? realReadFileSync;
  let key = "";
  let rows: Map<string, TaskClaimFields> | null = null;

  const loadOnce = (): Map<string, TaskClaimFields> | null => {
    let version: string;
    try {
      const s = stat(file);
      version = `${s.size}:${s.mtimeMs}`;
    } catch {
      return null;
    }
    if (version === key && rows !== null) return rows;
    try {
      const parsed: unknown = JSON.parse(read(file, "utf8"));
      const sessions = (parsed as { sessions?: unknown })?.sessions;
      if (typeof sessions !== "object" || sessions === null || Array.isArray(sessions)) return null;
      const next = new Map<string, TaskClaimFields>();
      for (const [id, row] of Object.entries(sessions as Record<string, unknown>)) {
        if (typeof row !== "object" || row === null) continue;
        const r = row as Record<string, unknown>;
        const fields: TaskClaimFields = {};
        if (typeof r.claimedBy === "string") fields.claimedBy = r.claimedBy;
        if (r.leadTaskKind === "task" || r.leadTaskKind === "skill-check") fields.leadTaskKind = r.leadTaskKind;
        next.set(id, fields);
      }
      key = version;
      rows = next;
      return rows;
    } catch {
      return null;
    }
  };

  const load = (): Map<string, TaskClaimFields> | null => loadOnce() ?? loadOnce();

  return (taskId) => {
    const map = load();
    if (map === null) return undefined;
    return map.get(taskId) ?? null;
  };
}
