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
 * A Shipwright 2.0 change card (`sw`) offers Open, Resume and "Stop run" only.
 *
 * Every item stops click propagation so the card's navigate-to-detail
 * handler doesn't double-fire. Testids preserved verbatim from TaskCard.tsx
 * (task-card-menu/-edit/-backlog/-close/-delete) for existing specs.
 */
import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArchiveRestore, Check, ChevronRight, ExternalLink, MoreHorizontal, Move, Pencil, Play, RotateCcw, Square, Trash2 } from "lucide-react";

import { useWidthClass } from "../../hooks/useWidthClass";
import { TaskCardActionSheet } from "./TaskCardActionSheet";
import { MOVE_COLUMNS, type SwCardMenuEntries, type TaskCardMenuProps } from "./taskCardMenuModel";
import { menuLayer } from "../../lib/menuLayer";

const ITEM_CLASS =
  "flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)] [&>svg]:shrink-0";

const TRIGGER_CLASS =
  "rounded p-1 text-[var(--color-muted)] transition-colors hover:bg-[var(--color-muted-bg)] hover:text-[var(--color-text)]";

function SwItems({ taskId, sw }: { taskId: string; sw: SwCardMenuEntries }) {
  const entries = [
    { id: "open", label: "Open", Icon: ExternalLink, run: sw.onOpen, busy: false },
    { id: "resume", label: sw.pending === "resume" ? "Preparing…" : "Resume", Icon: Play, run: sw.onResume, busy: sw.pending === "resume" },
    { id: "stop", label: sw.pending === "stop" ? "Stopping…" : "Stop run after this step", Icon: Square, run: sw.onStop, busy: sw.pending === "stop" },
  ];
  return entries.map(({ id, label, Icon, run, busy }) =>
    run ? (
      <DropdownMenu.Item
        key={id}
        onClick={(ev) => ev.stopPropagation()}
        onSelect={run}
        disabled={busy}
        className={`${ITEM_CLASS} data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40`}
        data-testid={`task-card-sw-${id}-${taskId}`}
      >
        <Icon size={16} aria-hidden="true" /> {label}
      </DropdownMenu.Item>
    ) : null,
  );
}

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
    <DropdownMenu.Root modal={false}>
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
      <DropdownMenu.Portal container={menuLayer()}>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="task-card-menu z-50 min-w-[160px] rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
        >
          {props.sw ? <SwItems taskId={taskId} sw={props.sw} /> : <>
          {/* Edit a task's fields. Available in every state; the dialog
              itself greys out the launch-shaping fields once started. */}
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onEdit}
            className={ITEM_CLASS}
            data-testid={`task-card-edit-${taskId}`}
          >
            <Pencil size={16} aria-hidden="true" /> Edit task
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
                <Move size={16} aria-hidden="true" />
                <span className="flex-1">Move to…</span>
                <ChevronRight size={14} aria-hidden="true" />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal container={menuLayer()}>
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
              <ArchiveRestore size={16} aria-hidden="true" /> Move to Backlog
            </DropdownMenu.Item>
          )}
          {/* Done → draft, preserving the session. */}
          {isDone && (
            <DropdownMenu.Item
              onClick={(ev) => ev.stopPropagation()}
              onSelect={onReopen}
              className={ITEM_CLASS}
              data-testid={`task-card-reopen-${taskId}`}
            >
              <RotateCcw size={16} aria-hidden="true" /> Re-open
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onClose}
            disabled={isDone}
            className={`${ITEM_CLASS} data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40`}
            data-testid={`task-card-close-${taskId}`}
          >
            <Check size={16} aria-hidden="true" /> Close (mark done)
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-[var(--color-border)]" />
          <DropdownMenu.Item
            onClick={(ev) => ev.stopPropagation()}
            onSelect={onDelete}
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[var(--color-error)] outline-none data-[highlighted]:bg-[var(--color-error-bg)]"
            data-testid={`task-card-delete-${taskId}`}
          >
            <Trash2 size={16} className="shrink-0" aria-hidden="true" /> Delete (remove from board)
          </DropdownMenu.Item>
          </>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
