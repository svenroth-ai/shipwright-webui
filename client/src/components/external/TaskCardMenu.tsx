/*
 * TaskCard ⋯-menu — extracted from TaskCard.tsx in
 * iterate-2026-05-31-reopen-done-task so TaskCard.tsx stays under its
 * bloat ceiling and the lifecycle actions get a focused, testable home.
 *
 * Items + gating:
 *   - "Edit task"        — always.
 *   - "Move to Backlog"  — the five In-Progress states (canMoveToBacklog).
 *   - "Re-open"          — `done` only (isDone). Counterpart of Backlog for
 *                          the terminal state: POSTs /reopen (state → draft)
 *                          so the user can Resume the completed session.
 *   - "Close (mark done)"— always; disabled once already done.
 *   - "Delete"           — always (the card decides confirm-vs-immediate).
 *
 * On a phone the same actions open as a bottom sheet (TaskCardActionSheet).
 *
 * Every item stops click propagation so the card's navigate-to-detail
 * handler doesn't double-fire. Testids preserved verbatim from TaskCard.tsx
 * (task-card-menu/-edit/-backlog/-close/-delete) for existing specs.
 */
import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronRight, MoreHorizontal } from "lucide-react";

import { useWidthClass } from "../../hooks/useWidthClass";
import { TaskCardActionSheet } from "./TaskCardActionSheet";
import { MOVE_COLUMNS, type TaskCardMenuProps } from "./taskCardMenuModel";

const ITEM_CLASS =
  "cursor-pointer rounded px-2 py-1 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)]";

const TRIGGER_CLASS =
  "rounded p-1 text-[var(--color-muted)] transition-colors hover:bg-[var(--color-muted-bg)] hover:text-[var(--color-text)]";

export function TaskCardMenu(props: TaskCardMenuProps) {
  const compact = useWidthClass() === "compact";
  const [sheetOpen, setSheetOpen] = useState(false);
  // Rotating away from the phone layout closes the sheet for good.
  if (!compact && sheetOpen) setSheetOpen(false);
  const {
  taskId,
  canMoveToBacklog,
  isDone,
  onEdit,
  onBacklog,
  onReopen,
  onClose,
  onDelete,
  currentColumn,
  onMoveColumn,
  stateSubmenu,
  } = props;

  if (compact) {
    return (
      // React bubbles portal events to the card, which would open the task.
      <span onClick={(ev) => ev.stopPropagation()} onPointerDown={(ev) => ev.stopPropagation()}>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={TRIGGER_CLASS}
          aria-label="Task actions"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          data-testid={`task-card-menu-${taskId}`}
        >
          <MoreHorizontal size={14} />
        </button>
        <TaskCardActionSheet {...props} open={sheetOpen} onOpenChange={setSheetOpen} />
      </span>
    );
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          onClick={(ev) => ev.stopPropagation()}
          className={TRIGGER_CLASS}
          aria-label="Task actions"
          data-testid={`task-card-menu-${taskId}`}
        >
          <MoreHorizontal size={14} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="task-card-menu z-50 min-w-[160px] rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
        >
          {/* Edit a task's fields. Available in every state; the dialog
              itself greys out the launch-shaping fields once started. */}
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onEdit}
            className={ITEM_CLASS}
            data-testid={`task-card-edit-${taskId}`}
          >
            Edit task
          </DropdownMenu.Item>
          {/* iterate-2026-06-17 — accessible "Move to column" submenu: the
              keyboard / touch / screen-reader path for the board DnD. Pure
              boardColumn move (decoupled from session state). Hidden when no
              handler is wired (back-compat with TaskCardMenu's old callers). */}
          {onMoveColumn && (
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger
                onClick={(ev) => ev.stopPropagation()}
                className={`${ITEM_CLASS} flex items-center justify-between data-[state=open]:bg-[var(--color-muted-bg)]`}
                data-testid={`task-card-movecol-trigger-${taskId}`}
              >
                <span>Move to…</span>
                <ChevronRight size={14} aria-hidden="true" />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  sideOffset={2}
                  className="task-card-menu z-50 min-w-[140px] rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
                >
                  {MOVE_COLUMNS.map(({ col, label }) => (
                    <DropdownMenu.Item
                      key={col}
                      onClick={(ev) => ev.stopPropagation()}
                      onSelect={() => onMoveColumn(col)}
                      disabled={col === currentColumn}
                      className={`${ITEM_CLASS} data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40`}
                      data-testid={`task-card-movecol-${col}-${taskId}`}
                    >
                      {label}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          )}
          {stateSubmenu}
          {/* iterate-2026-05-17-move-to-backlog (FR-01.32): In-Progress → draft. */}
          {canMoveToBacklog && (
            <DropdownMenu.Item
              onClick={(ev) => ev.stopPropagation()}
              onSelect={onBacklog}
              className={ITEM_CLASS}
              data-testid={`task-card-backlog-${taskId}`}
            >
              Move to Backlog
            </DropdownMenu.Item>
          )}
          {/* iterate-2026-05-31-reopen-done-task: done → draft. The card then
              shows Resume (firstJsonlObservedAt is set), not a fresh Launch. */}
          {isDone && (
            <DropdownMenu.Item
              onClick={(ev) => ev.stopPropagation()}
              onSelect={onReopen}
              className={ITEM_CLASS}
              data-testid={`task-card-reopen-${taskId}`}
            >
              Re-open
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onClose}
            disabled={isDone}
            className={`${ITEM_CLASS} data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40`}
            data-testid={`task-card-close-${taskId}`}
          >
            Close (mark done)
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onDelete}
            className="cursor-pointer rounded px-2 py-1 text-[var(--color-error)] outline-none data-[highlighted]:bg-[var(--color-error-bg)]"
            data-testid={`task-card-delete-${taskId}`}
          >
            Delete (remove from board)
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
