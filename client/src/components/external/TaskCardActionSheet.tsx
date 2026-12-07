/*
 * TaskCardActionSheet — the phone form of the card's ⋯ menu (FR-01.38).
 * Same items, gating and testids as TaskCardMenu; submenus become groups.
 */
import { Sheet } from "../common/Sheet";
import { MOVE_COLUMNS, type TaskCardMenuProps } from "./taskCardMenuModel";

type Props = TaskCardMenuProps & { open: boolean; onOpenChange: (open: boolean) => void };

export function TaskCardActionSheet(p: Props) {
  // Close first, act on the next tick: an action may open its own dialog.
  const run = (action: () => void) => () => {
    p.onOpenChange(false);
    setTimeout(action, 0);
  };
  const item = (testId: string, label: string, action: () => void, extra?: { disabled?: boolean; danger?: boolean }) => (
    <button
      type="button"
      className={`sw-action${extra?.danger ? " sw-action--danger" : ""}`}
      disabled={extra?.disabled}
      onClick={run(action)}
      data-testid={`${testId}-${p.taskId}`}
    >
      {label}
    </button>
  );

  return (
    <Sheet open={p.open} onOpenChange={p.onOpenChange} title="Task actions" testId="task-card-action-sheet">
      <div className="sw-actions">
        {item("task-card-edit", "Edit task", p.onEdit)}
        {p.canMoveToBacklog && item("task-card-backlog", "Move to Backlog", p.onBacklog)}
        {p.isDone && item("task-card-reopen", "Re-open", p.onReopen)}
        {item("task-card-close", "Close (mark done)", p.onClose, { disabled: p.isDone })}
        {p.onMoveColumn && (
          <div role="group" aria-label="Move to">
            <div className="sw-action-heading">Move to</div>
            {MOVE_COLUMNS.map(({ col, label }) => (
              <div key={col}>
                {item(`task-card-movecol-${col}`, label, () => p.onMoveColumn?.(col), { disabled: col === p.currentColumn })}
              </div>
            ))}
          </div>
        )}
        {p.stateSubmenu}
        {item("task-card-delete", "Delete (remove from board)", p.onDelete, { danger: true })}
      </div>
    </Sheet>
  );
}
