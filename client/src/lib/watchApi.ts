/*
 * watchApi.ts — the "Watched by" control of a task (assistant-sessions WU 12, AS-6) over
 * `GET|POST /api/org/tasks/:taskId/watch`.
 *
 * Every type below is a VERBATIM mirror of `server/src/types/org-watch.ts` (canonical) — CLAUDE.md DO-NOT #7,
 * guarded by `server/src/types/org-watch-schema-sync.test.ts`. Set and clear go through `leadwright watch set|clear`
 * with the operator secret, which stays on the server.
 */

import { decodeApiError } from "./externalApi";
import { ORG_API } from "./orgApi";

/** An assistant the operator may put on a task. */
export interface WatchCandidateView {
  id: string;
  name: string;
  /** Only a watcher in `acts` may answer the watched session; one in `proposes` proposes answers as inbox items; `watches` only observes. */
  stage: "watches" | "proposes" | "acts";
  /** Inactive assistants are not woken, so the control says so. */
  status: "active" | "inactive";
}

/** Who watches one task, and who may be put on it. */
export interface WatchView {
  taskId: string;
  /** The assistant that watches this task; null when none does. */
  assistantId: string | null;
  /** Its display name (its id when the record is gone); null with `assistantId`. */
  assistantName: string | null;
  /** The watcher's stage; null when none watches or its record is gone. */
  stage: "watches" | "proposes" | "acts" | null;
  /** When the operator set it; null when none watches. */
  at: string | null;
  /** The assistants that may be put on a task (not archived), by name. */
  candidates: WatchCandidateView[];
}

/** What `leadwright watch set|clear` did. */
export interface WatchChangeView {
  taskId: string;
  /** The task's watcher after the call; null after a clear. */
  assistantId: string | null;
  /** False when `set` named the assistant that already watched. */
  changed: boolean;
}

export const watchKeys = {
  task: (taskId: string) => ["org", "task-watch", taskId] as const,
};

const url = (taskId: string) => `${ORG_API}/tasks/${encodeURIComponent(taskId)}/watch`;

/** `GET /api/org/tasks/:taskId/watch` — who watches the task (no CLI call). */
export async function fetchTaskWatch(taskId: string): Promise<WatchView> {
  const r = await fetch(url(taskId), { cache: "no-store" });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as WatchView;
}

/** `POST /api/org/tasks/:taskId/watch` — `leadwright watch set` with an assistant id, `watch clear` with null (operator secret on the server). */
export async function changeTaskWatch(taskId: string, assistant: string | null): Promise<WatchChangeView> {
  const r = await fetch(url(taskId), { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ assistant }) });
  if (!r.ok) throw await decodeApiError(r);
  return (await r.json()) as WatchChangeView;
}
