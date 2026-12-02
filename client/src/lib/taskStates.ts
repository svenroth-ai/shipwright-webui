/*
 * taskStates.ts — client side of the user-maintained "Task state" vocabulary.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * VERBATIM mirror of the shapes in `server/src/core/task-states.ts` (DO-NOT #7:
 * independent workspaces, no cross-package import). Parity is guarded by
 * `server/src/test/task-states-mirror.test.ts`.
 *
 * Vocabulary (see the server header for the full rationale):
 *   - SESSION state = `ExternalTask.state`, derived by code (technical).
 *   - TASK state    = `ExternalTask.taskStateId`, picked by the user (content).
 */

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

export const MAX_CUSTOM_TASK_STATES = 30;
export const MAX_TASK_STATE_LABEL = 32;

const HEX: Record<TaskStateColor, string> = {
  slate: "#64748b",
  blue: "#3b82f6",
  green: "#16a34a",
  amber: "#d97706",
  red: "#dc2626",
  purple: "#7c3aed",
  teal: "#0d9488",
  pink: "#db2777",
};

/** Swatch colour for a palette key (settings dots, select hints). */
export function taskStateHex(color: TaskStateColor): string {
  return HEX[color];
}

/** Badge colours: a soft tint of the palette colour with a darkened text. */
export function taskStateBadgeStyle(color: TaskStateColor): { backgroundColor: string; color: string } {
  const hex = HEX[color];
  return {
    backgroundColor: `color-mix(in srgb, ${hex} 16%, transparent)`,
    color: `color-mix(in srgb, ${hex} 72%, black)`,
  };
}

/** What a badge renders for an id that is no longer in the list. */
export const UNKNOWN_TASK_STATE_COLOR: TaskStateColor = "slate";

/**
 * Resolve a task's `taskStateId` against the current list. An id that was
 * deleted from the list (tasks are deliberately left untouched) resolves to a
 * neutral grey entry that still shows the raw id, so nothing silently vanishes.
 */
export function resolveTaskState(
  id: string | undefined,
  list: readonly TaskStateDef[] | undefined,
): (TaskStateDef & { unknown?: true }) | undefined {
  if (!id) return undefined;
  const hit = list?.find((s) => s.id === id);
  if (hit) return hit;
  return { id, label: id, color: UNKNOWN_TASK_STATE_COLOR, column: null, unknown: true };
}

/** States a user may pick for a task — builtins mirror columns and are not selectable (yet). */
export function selectableTaskStates(list: readonly TaskStateDef[] | undefined): TaskStateDef[] {
  return (list ?? []).filter((s) => !s.builtin);
}
