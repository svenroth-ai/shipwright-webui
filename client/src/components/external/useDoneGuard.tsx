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
 *
 * Phone and tablet (FR-01.38): a pure column move that succeeded offers Undo
 * (lib/columnMoveUndo). A move that reopens or ends a session never does, nor
 * does a move whose reverse would put the card (back) into Done: Done has its
 * own question, and Undo must not step around it.
 */
import { useState, type ReactNode } from "react";

import { useCloseExternalTask, useSetBoardColumn } from "../../hooks/useExternalTasks";
import { useTouchLayout } from "../../hooks/useTouchLayout";
import { moveReopensTask, resolveBoardColumn, type BoardColumn } from "../../lib/boardColumnApi";
import { noteMove, offerMoveUndo } from "../../lib/columnMoveUndo";
import { isSwChangeCard } from "../../lib/swBoard";
import { getTask, type ExternalTask } from "../../lib/externalApi";
import { doneAsksFirst, doneEndsTerminal } from "../../lib/workSession";
import { ConfirmEndSessionDialog } from "./ConfirmEndSessionDialog";
import { useTaskDialogs } from "./taskDialogContext";

export function useDoneGuard(): {
  move: (task: ExternalTask, column: BoardColumn) => void;
  close: (task: ExternalTask, onClosed?: () => void) => void;
  dialog: ReactNode;
} {
  const setColumn = useSetBoardColumn();
  const closeMut = useCloseExternalTask();
  const touchLayout = useTouchLayout();
  const host = useTaskDialogs();
  const [asked, setAsked] = useState<{ title: string; run: () => void } | null>(null);
  const afterAsking = (task: ExternalTask, run: () => void) => {
    if (!doneAsksFirst(task)) run();
    else if (host) host.confirmEndSession(task.title, run);
    else setAsked({ title: task.title, run });
  };

  return {
    move: (task, column) => {
      const { taskId, title } = task;
      if (column === "done" && doneEndsTerminal(task)) {
        afterAsking(task, () => {
          noteMove(taskId);
          setColumn.mutate({ taskId, column, close: true });
        });
        return;
      }
      // A 2.0 change has no reopen: its state is the core's, a move is the column alone.
      const sw = isSwChangeCard(task);
      const reopen = !sw && moveReopensTask(task.state, column);
      const from = resolveBoardColumn(task);
      const move = noteMove(taskId);
      if (reopen || !touchLayout || from === column || from === "done") {
        setColumn.mutate({ taskId, column, reopen });
        return;
      }
      // A promise, not a mutate() callback: the card that asked has usually
      // left the screen by the time the server answers.
      void setColumn.mutateAsync({ taskId, column, reopen }).then(
        () =>
          offerMoveUndo({
            taskId,
            title,
            move,
            to: column,
            // A card finished in the meantime would need a reopen to leave Done.
            currentColumn: () =>
              getTask(taskId).then((now) => (!sw && moveReopensTask(now.state, from) ? null : resolveBoardColumn(now))),
            undo: () => setColumn.mutateAsync({ taskId, column: from }),
          }),
        () => {},
      );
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
