/*
 * useDoneGuard — the one way a card gets to Done (FR-01.82), shared by the board
 * drag, the card menu, the list and the detail page.
 *
 * A card whose session an assistant started goes through /close, which ends its
 * terminal; the pure column move (/column, DO-NOT #23) would leave a session with
 * the operator's rights running behind a card that looks finished. While that
 * session runs, or a terminal opened on the card since is still there, the
 * operator is asked first, and cancelling sends nothing. Every other card behaves
 * as before. No Undo: an ended session cannot be brought back.
 */
import { useState, type ReactNode } from "react";

import { useCloseExternalTask, useSetBoardColumn } from "../../hooks/useExternalTasks";
import { moveReopensTask, type BoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask } from "../../lib/externalApi";
import { doneAsksFirst, doneEndsTerminal } from "../../lib/workSession";
import { ConfirmEndSessionDialog } from "./ConfirmEndSessionDialog";

export function useDoneGuard(): {
  move: (task: ExternalTask, column: BoardColumn) => void;
  close: (task: ExternalTask, onClosed?: () => void) => void;
  dialog: ReactNode;
} {
  const setColumn = useSetBoardColumn();
  const closeMut = useCloseExternalTask();
  const [asked, setAsked] = useState<{ title: string; run: () => void } | null>(null);
  const afterAsking = (task: ExternalTask, run: () => void) => {
    if (doneAsksFirst(task)) setAsked({ title: task.title, run });
    else run();
  };

  return {
    move: (task, column) => {
      const { taskId } = task;
      if (column === "done" && doneEndsTerminal(task)) afterAsking(task, () => setColumn.mutate({ taskId, column, close: true }));
      else setColumn.mutate({ taskId, column, reopen: moveReopensTask(task.state, column) });
    },
    close: (task, onClosed) =>
      afterAsking(task, () => (onClosed ? closeMut.mutate(task.taskId, { onSuccess: onClosed }) : closeMut.mutate(task.taskId))),
    dialog: asked && (
      <ConfirmEndSessionDialog
        title={asked.title}
        onCancel={() => setAsked(null)}
        onConfirm={() => {
          setAsked(null);
          asked.run();
        }}
      />
    ),
  };
}
