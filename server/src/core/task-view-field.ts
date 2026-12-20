/*
 * task-view-field.ts — the per-task view override on the task row (FR-01.86, unit 4).
 *
 * `view: "terminal"` means "show this task as the embedded terminal even though Settings says chat".
 * There is no stored "chat" value: absent follows Settings. Written only by the handover route
 * (external/task-view/); lives in its own module so sdk-sessions-validate.ts stays under its ceiling.
 * Anything else on disk is dropped (the store's soft-drop rule), never kept.
 */

export interface TaskViewFields {
  view?: "terminal";
}

export function readTaskView(src: Record<string, unknown>): TaskViewFields {
  return src.view === "terminal" ? { view: "terminal" } : {};
}
