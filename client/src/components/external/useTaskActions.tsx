/*
 * useTaskActions — what a task offers wherever it is drawn: its ⋯ menu, its one
 * primary button (Launch / Resume / open terminal) and the dialogs they open.
 * Shared by the board card and the phone list row (FR-01.38). On the board the
 * dialogs are held by the page (TaskDialogHost), not by the card.
 */
import { useState, type ReactNode } from "react";

import {
  useDeleteExternalTask,
  useMoveTaskToBacklog,
  useReopenExternalTask,
} from "../../hooks/useExternalTasks";
import { resolveBoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask, ExternalTaskState } from "../../lib/externalApi";
import { hasLaunchedBefore, isInProgressState } from "../../lib/taskLifecycle";
import { workSessionRunning } from "../../lib/workSession";
import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import { EditTaskModal } from "./EditTaskModal";
import { OpenTerminalButton } from "./OpenTerminalButton";
import { TaskCardMenu } from "./TaskCardMenu";
import { TaskCardStateSubmenu } from "./TaskCardStateSubmenu";
import { useTaskDialogs } from "./taskDialogContext";
import { TerminalLaunchButton } from "./TerminalLaunchButton";
import { useDoneGuard } from "./useDoneGuard";

const NONTERMINAL_STATES: ExternalTaskState[] = ["active", "idle", "awaiting_external_start"];

export function useTaskActions(task: ExternalTask): { menu: ReactNode; primary: ReactNode; dialogs: ReactNode } {
  const done = useDoneGuard();
  const host = useTaskDialogs();
  const deleteMut = useDeleteExternalTask();
  const backlogMut = useMoveTaskToBacklog();
  const reopenMut = useReopenExternalTask();
  const [confirmDelete, setConfirmDelete] = useState(false);
  // iterate-2026-05-18-edit-task-dialog — the Edit Task dialog is opened
  // from the ⋯ menu via state (NOT nested in the Radix DropdownMenu —
  // that traps focus and unmounts the dialog when the menu closes).
  const [editOpen, setEditOpen] = useState(false);

  const workRunning = workSessionRunning(task);
  const isDraft = task.state === "draft";
  const isDone = task.state === "done";
  // A `draft` that has already run must Resume, never fresh-Launch: Claude
  // rejects a used session id (FR-01.01 AC-6).
  const launchedBefore = hasLaunchedBefore(task);

  const onDelete = () => {
    const run = () => deleteMut.mutate(task.taskId);
    if (!NONTERMINAL_STATES.includes(task.state)) run();
    else if (host) host.confirmDelete(task, run);
    else setConfirmDelete(true);
  };

  const menu = (
    <TaskCardMenu
      taskId={task.taskId}
      title={task.title}
      canMoveToBacklog={isInProgressState(task.state)}
      isDone={isDone}
      onEdit={() => (host ? host.edit(task) : setEditOpen(true))}
      onBacklog={() => backlogMut.mutate(task.taskId)}
      onReopen={() => reopenMut.mutate(task.taskId)}
      onClose={() => done.close(task)}
      onDelete={onDelete}
      currentColumn={resolveBoardColumn(task)}
      stateSubmenu={<TaskCardStateSubmenu task={task} />}
      onMoveColumn={(column) => done.move(task, column)}
    />
  );

  // Backlog (never launched) → green Launch. Active, idle or a draft that ran →
  // Resume. A running assistant session is only opened. Done → nothing.
  const resume = (isDraft && launchedBefore) || task.state === "idle" || task.state === "active";
  const launch = isDraft && !launchedBefore;
  const primary = isDone ? null : workRunning ? (
    <OpenTerminalButton taskId={task.taskId} />
  ) : launch || resume ? (
    <span data-testid={`task-card-${launch ? "launch" : "resume"}-${task.taskId}`}>
      <TerminalLaunchButton task={task} variant="solid" color={launch ? "green" : "orange"} size="xs" resume={resume} />
    </span>
  ) : null;

  const dialogs = host ? null : (
    <>
      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        task={task}
        onConfirm={() => {
          deleteMut.mutate(task.taskId);
          setConfirmDelete(false);
        }}
      />
      <EditTaskModal open={editOpen} onOpenChange={setEditOpen} task={task} />
      {done.dialog}
    </>
  );

  return { menu, primary, dialogs };
}
