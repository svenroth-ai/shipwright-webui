/*
 * TaskCardActionSheet — the phone form of the card's ⋯ menu (FR-01.38).
 * Same items, gating and testids as TaskCardMenu. "Move to…" and "Task state…"
 * open a second page of the sheet, so every entry of the menu fits on screen.
 */
import { ArchiveRestore, Check, ExternalLink, Move, Pencil, Play, RotateCcw, Square, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Sheet } from "../common/Sheet";
import { MOVE_COLUMNS, type TaskCardMenuProps } from "./taskCardMenuModel";
import { BOARD_COLUMN_LABEL } from "../../lib/boardColumnLabels";
import { TaskSheetViewContext, type TaskSheetView } from "./taskSheetView";

type Props = TaskCardMenuProps & { open: boolean; onOpenChange: (open: boolean) => void };

export function TaskCardActionSheet(p: Props) {
  const [view, setView] = useState<TaskSheetView>("root");
  // A reopened sheet starts on its menu.
  if (!p.open && view !== "root") setView("root");

  // Close first, act on the next tick: an action may open its own dialog.
  const run = (action: () => void) => () => {
    p.onOpenChange(false);
    setTimeout(action, 0);
  };
  const item = (
    testId: string,
    icon: ReactNode,
    label: string,
    action: () => void,
    extra?: { disabled?: boolean; danger?: boolean; current?: boolean },
  ) => (
    <button
      type="button"
      className={`sw-action${extra?.danger ? " sw-action--danger" : ""}`}
      disabled={extra?.disabled}
      onClick={run(action)}
      data-testid={`${testId}-${p.taskId}`}
    >
      {icon && <span className="sw-action-icon" aria-hidden="true">{icon}</span>}
      <span className="sw-action-label">{label}</span>
      {extra?.current && <Check size={18} aria-hidden="true" />}
    </button>
  );

  const title = view === "move" ? "Move to" : view === "state" ? "Task state" : (p.title ?? "Task actions");

  const moveEntry = p.onMoveColumn && (
    <button type="button" className="sw-action" onClick={() => setView("move")} data-testid={`task-card-movecol-trigger-${p.taskId}`}>
      <span className="sw-action-icon" aria-hidden="true"><Move size={20} /></span>
      <span className="sw-action-label">Move to…</span>
    </button>
  );

  return (
    <Sheet open={p.open} onOpenChange={p.onOpenChange} title={title} testId="task-card-action-sheet">
      <TaskSheetViewContext.Provider value={{ view, setView }}>
        <div className="sw-actions">
          {p.sw ? view === "root" && (
            <>
              {item("task-card-sw-open", <ExternalLink size={20} />, "Open", p.sw.onOpen)}
              {p.sw.onResume && item("task-card-sw-resume", <Play size={20} />, p.sw.pending === "resume" ? "Preparing…" : "Resume", p.sw.onResume, { disabled: p.sw.pending === "resume" })}
              {p.sw.onStop && item("task-card-sw-stop", <Square size={20} />, p.sw.pending === "stop" ? "Stopping…" : "Stop run after this step", p.sw.onStop, { disabled: p.sw.pending === "stop" })}
              {p.sw.onReopen && item("task-card-sw-reopen", <RotateCcw size={20} />, "Re-open", p.sw.onReopen)}
              {moveEntry}
            </>
          ) : <>
          {view === "root" && (
            <>
              {item("task-card-edit", <Pencil size={20} />, "Edit task", p.onEdit)}
              {moveEntry}
            </>
          )}
          {/* the task-state entry draws its own row here and its choices on the "state" page */}
          {view !== "move" && p.stateSubmenu}
          {view === "root" && (
            <>
              {p.canMoveToBacklog && item("task-card-backlog", <ArchiveRestore size={20} />, "Move to Backlog", p.onBacklog)}
              {p.isDone && item("task-card-reopen", <RotateCcw size={20} />, "Re-open", p.onReopen)}
              {item("task-card-close", <Check size={20} />, "Close (mark done)", p.onClose, { disabled: p.isDone })}
              <div className="sw-action-rule" role="separator" />
              {item("task-card-delete", <Trash2 size={20} />, "Delete (remove from board)", p.onDelete, { danger: true })}
            </>
          )}
          </>}
          {view === "move" &&
            MOVE_COLUMNS.map(({ col }) => (
              <div key={col}>
                {item(`task-card-movecol-${col}`, null, BOARD_COLUMN_LABEL[col], () => p.onMoveColumn?.(col), {
                  disabled: col === p.currentColumn,
                  current: col === p.currentColumn,
                })}
              </div>
            ))}
        </div>
        <div className="sw-sheet-cancel">
          <button type="button" className="btn-outline" onClick={() => p.onOpenChange(false)} data-testid="task-card-action-cancel">
            Cancel
          </button>
        </div>
      </TaskSheetViewContext.Provider>
    </Sheet>
  );
}
