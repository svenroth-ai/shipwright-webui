/*
 * TaskDialogHost — the task dialogs of the board, held at page level (FR-01.38).
 *
 * A card or list row is not a safe owner: turning a phone swaps the whole board
 * body, and a card can leave the visible column while its dialog is open. Either
 * would take the dialog, and what was typed into it, with it. Without a host
 * (the task page) the caller keeps its own dialog.
 */
import { useMemo, useState, type ReactNode } from "react";

import type { ExternalTask } from "../../lib/externalApi";
import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import { ConfirmEndSessionDialog } from "./ConfirmEndSessionDialog";
import { EditTaskModal } from "./EditTaskModal";
import { TaskDialogContext, type TaskDialogs } from "./taskDialogContext";

export function TaskDialogHost({ tasks, children }: { tasks: ExternalTask[]; children: ReactNode }) {
  const [edit, setEdit] = useState<{ task: ExternalTask; open: boolean } | null>(null);
  const [remove, setRemove] = useState<{ task: ExternalTask; run: () => void } | null>(null);
  const [end, setEnd] = useState<{ title: string; run: () => void } | null>(null);

  const api = useMemo<TaskDialogs>(
    () => ({
      edit: (task) => setEdit({ task, open: true }),
      confirmDelete: (task, run) => setRemove({ task, run }),
      confirmEndSession: (title, run) => setEnd({ title, run }),
    }),
    [],
  );
  // Keyed by task id: show the task as it is now, not as it was when opened.
  const live = (task: ExternalTask) => tasks.find((t) => t.taskId === task.taskId) ?? task;

  return (
    <TaskDialogContext.Provider value={api}>
      {children}
      {edit && (
        <EditTaskModal
          key={edit.task.taskId}
          open={edit.open}
          onOpenChange={(open) => setEdit({ task: edit.task, open })}
          task={live(edit.task)}
          deleted={!tasks.some((t) => t.taskId === edit.task.taskId)}
        />
      )}
      {remove && (
        <ConfirmDeleteDialog
          open
          onOpenChange={(open) => {
            if (!open) setRemove(null);
          }}
          task={live(remove.task)}
          onConfirm={() => {
            setRemove(null);
            remove.run();
          }}
        />
      )}
      {end && (
        <ConfirmEndSessionDialog
          title={end.title}
          onCancel={() => setEnd(null)}
          onConfirm={() => {
            setEnd(null);
            end.run();
          }}
        />
      )}
    </TaskDialogContext.Provider>
  );
}
