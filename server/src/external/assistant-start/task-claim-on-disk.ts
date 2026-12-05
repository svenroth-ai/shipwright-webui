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
 * classification needs are kept. The file is opened once and its size and
 * mtime are taken from that descriptor (fstat), so the version and the bytes
 * read always belong to the same file (no stat-then-read race). A read is
 * tried twice; when both fail, the last map that parsed is used (Leadwright
 * replaces the file by rename, and Windows can answer EPERM/EBUSY for that
 * moment, so an ordinary task keeps its shell). Only when nothing ever parsed
 * is the answer `undefined`; the gate then refuses a shell unless Leadwright
 * is not set up at all. Accepted residual: a claim written in the very
 * rename window that also fails both reads is seen on the next attach.
 */
import { closeSync, fstatSync, openSync, readFileSync } from "node:fs";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import { readTaskAssistantSession } from "../../core/task-assistant-session.js";

export type TaskClaimFields = Pick<ExternalTask, "claimedBy" | "leadTaskKind" | "assistantSession">;

/** One read of the file: its version (size + mtime of the opened descriptor) and, on demand, its text. */
export type ReadTaskFile = (file: string, ifChangedFrom: string) => { version: string; text: string | null };

/** Opens once; fstat and the read use the same descriptor. `text` is null when the version is unchanged. */
export const readTaskFile: ReadTaskFile = (file, ifChangedFrom) => {
  const fd = openSync(file, "r");
  try {
    const s = fstatSync(fd);
    const version = `${s.size}:${s.mtimeMs}`;
    return { version, text: version === ifChangedFrom ? null : readFileSync(fd, "utf8") };
  } finally {
    closeSync(fd);
  }
};

/** Returns a reader: taskId -> its claim fields on disk, `null` when the task is not on disk, `undefined` when the file never parsed. */
export function createTaskClaimOnDisk(file: string, read: ReadTaskFile = readTaskFile): (taskId: string) => TaskClaimFields | null | undefined {
  let key = "";
  let rows: Map<string, TaskClaimFields> | null = null;

  const loadOnce = (): Map<string, TaskClaimFields> | null => {
    try {
      const { version, text } = read(file, rows === null ? "" : key);
      if (text === null) return rows;
      const sessions = (JSON.parse((text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)) as { sessions?: unknown } | null)?.sessions;
      if (typeof sessions !== "object" || sessions === null || Array.isArray(sessions)) return null;
      const next = new Map<string, TaskClaimFields>();
      for (const [id, row] of Object.entries(sessions as Record<string, unknown>)) {
        if (typeof row !== "object" || row === null) continue;
        const r = row as Record<string, unknown>;
        const fields: TaskClaimFields = {};
        if (typeof r.claimedBy === "string") fields.claimedBy = r.claimedBy;
        if (r.leadTaskKind === "task" || r.leadTaskKind === "skill-check" || r.leadTaskKind === "wake") fields.leadTaskKind = r.leadTaskKind;
        Object.assign(fields, readTaskAssistantSession(r)); // WU 4A2: a row with a session record stays the assistant's
        next.set(id, fields);
      }
      key = version;
      rows = next;
      return rows;
    } catch {
      return null;
    }
  };

  const load = (): Map<string, TaskClaimFields> | null => loadOnce() ?? loadOnce() ?? rows;

  return (taskId) => {
    const map = load();
    if (map === null) return undefined;
    return map.get(taskId) ?? null;
  };
}
