/*
 * types/org-watch.ts — canonical shapes of the "Watched by" control on a task (assistant-sessions WU 12, AS-6).
 * Verbatim client mirror: `client/src/lib/watchApi.ts` (CLAUDE.md DO-NOT #7), guarded by `org-watch-schema-sync.test.ts`.
 *
 *   GET  /api/org/tasks/:taskId/watch   -> WatchView (B1's reader of leadwright.json; no CLI)
 *   POST /api/org/tasks/:taskId/watch   -> WatchChangeView (`leadwright watch set|clear`, operator)
 */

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
