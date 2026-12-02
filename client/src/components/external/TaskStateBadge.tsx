/*
 * TaskStateBadge — the user-owned TASK state shown on a card / detail header.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 *
 * Distinct from the SESSION state (StatePill, technical liveness): this is a
 * coloured pill carrying the user's own word ("Paused", "Under review", …).
 * An id that was deleted from the Settings list renders neutral grey with the
 * raw id (`data-unknown`) — a deleted state never makes a task vanish.
 */
import { useTaskStates } from "../../hooks/useTaskStates";
import { resolveTaskState, taskStateBadgeStyle } from "../../lib/taskStates";

interface Props {
  taskStateId: string | undefined;
  taskId?: string;
}

export function TaskStateBadge({ taskStateId, taskId }: Props) {
  const { data: list } = useTaskStates();
  const state = resolveTaskState(taskStateId, list);
  if (!state) return null;
  return (
    <span
      className="inline-flex max-w-[140px] items-center truncate rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4"
      style={taskStateBadgeStyle(state.color)}
      data-testid={taskId ? `task-state-badge-${taskId}` : "task-state-badge"}
      data-unknown={state.unknown || undefined}
      title={state.unknown ? `"${state.id}" is no longer in the task-state list` : `Task state: ${state.label}`}
    >
      {state.label}
    </span>
  );
}
