/*
 * task-states.ts — the user-maintained "Task state" vocabulary.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Two independent axes describe a task:
 *   - SESSION state (`ExternalTask.state`) — technical, derived by code from
 *     the Claude session (draft / active / idle / done / …). Never edited here.
 *   - TASK state (`ExternalTask.taskStateId`) — content-level, set ONLY by the
 *     user, drawn from the list defined here (Paused, Under review, …).
 *
 * The list is global (one per webui install), kept OUTSIDE every repo in the
 * registry dir (DO-NOT #33). Three entries are BUILTIN and locked: they mirror
 * the three board columns (`column` = the board column they stand for). They
 * exist now so a later change can give every state a column and make the
 * columns dynamic WITHOUT touching this data shape. Until then a task's column
 * stays the user-owned `boardColumn` (DO-NOT #23) — builtins are listed in
 * Settings but are not selectable per task, so there is no second source of
 * truth for the column. Custom entries carry `column: null` for now.
 *
 * Mirrored verbatim client-side in `client/src/lib/taskStates.ts` (DO-NOT #7:
 * independent workspaces, no cross-package import); parity is guarded by
 * `server/src/test/task-states-mirror.test.ts`.
 */
import { randomUUID } from "node:crypto";

export const TASK_STATE_COLORS = [
  "slate",
  "blue",
  "green",
  "amber",
  "red",
  "purple",
  "teal",
  "pink",
] as const;
export type TaskStateColor = (typeof TASK_STATE_COLORS)[number];

export type TaskStateColumn = "backlog" | "in_progress" | "done";

export interface TaskStateDef {
  id: string;
  label: string;
  color: TaskStateColor;
  /** Board column this state stands for; `null` = no column mapping (yet). */
  column: TaskStateColumn | null;
  /** Locked system entry — not deletable, not editable, not per-task selectable. */
  builtin?: true;
}

export const BUILTIN_TASK_STATES: readonly TaskStateDef[] = [
  { id: "builtin-backlog", label: "Backlog", color: "slate", column: "backlog", builtin: true },
  { id: "builtin-in-progress", label: "In Progress", color: "blue", column: "in_progress", builtin: true },
  { id: "builtin-done", label: "Done", color: "green", column: "done", builtin: true },
];

/** Seeded custom states on a fresh install (the user may edit or delete them). */
export const DEFAULT_CUSTOM_TASK_STATES: readonly TaskStateDef[] = [
  { id: "paused", label: "Paused", color: "amber", column: null },
  { id: "under-review", label: "Under review", color: "purple", column: null },
  { id: "blocked", label: "Blocked", color: "red", column: null },
  { id: "waiting", label: "Waiting", color: "teal", column: null },
];

export const MAX_CUSTOM_TASK_STATES = 30;
export const MAX_TASK_STATE_LABEL = 32;

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/** Syntactic check for a persisted/PATCHed `taskStateId` (existence is not required). */
export function isTaskStateId(v: unknown): v is string {
  return typeof v === "string" && ID_RE.test(v);
}

export type NormalizeResult =
  | { ok: true; value: TaskStateDef[] }
  | { ok: false; error: string };

/**
 * Validate + normalize the user's CUSTOM list (builtins are never accepted
 * from a client). Ids are kept when valid, generated otherwise. `column` is
 * forced to null for now (see header). Labels are unique case-insensitively
 * across builtins + custom.
 */
export function normalizeCustomTaskStates(input: unknown): NormalizeResult {
  if (!Array.isArray(input)) return { ok: false, error: "states must be an array" };
  if (input.length > MAX_CUSTOM_TASK_STATES) {
    return { ok: false, error: `at most ${MAX_CUSTOM_TASK_STATES} custom states` };
  }
  const ids = new Set<string>(BUILTIN_TASK_STATES.map((b) => b.id));
  const labels = new Set<string>(BUILTIN_TASK_STATES.map((b) => b.label.toLowerCase()));
  const out: TaskStateDef[] = [];
  for (const raw of input) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return { ok: false, error: "each state must be an object" };
    }
    const r = raw as Record<string, unknown>;
    const label = typeof r.label === "string" ? r.label.trim() : "";
    if (label.length === 0 || label.length > MAX_TASK_STATE_LABEL || CONTROL_RE.test(label)) {
      return { ok: false, error: `label must be 1-${MAX_TASK_STATE_LABEL} printable characters` };
    }
    if (labels.has(label.toLowerCase())) return { ok: false, error: `duplicate label: ${label}` };
    const color = r.color;
    if (!(TASK_STATE_COLORS as readonly unknown[]).includes(color)) {
      return { ok: false, error: `color must be one of ${TASK_STATE_COLORS.join(", ")}` };
    }
    let id = r.id;
    if (id !== undefined && id !== null && id !== "") {
      if (!isTaskStateId(id) || id.startsWith("builtin-")) return { ok: false, error: `invalid id: ${String(id)}` };
      if (ids.has(id)) return { ok: false, error: `duplicate id: ${id}` };
    } else {
      do id = `ts-${randomUUID().slice(0, 8)}`;
      while (ids.has(id as string));
    }
    ids.add(id as string);
    labels.add(label.toLowerCase());
    out.push({ id: id as string, label, color: color as TaskStateColor, column: null });
  }
  return { ok: true, value: out };
}

/** The full list as served: locked builtins first, then the user's custom list. */
export function withBuiltins(custom: readonly TaskStateDef[]): TaskStateDef[] {
  return [...BUILTIN_TASK_STATES.map((b) => ({ ...b })), ...custom.map((c) => ({ ...c }))];
}
