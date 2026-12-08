/*
 * Undo for a board column move (FR-01.38).
 *
 * Undo is offered only for a pure column move that succeeded, and applies only
 * while the card is still where that move put it AND nothing has moved it since
 * (a card moved away and back again is a newer decision). Every path that
 * changes a card's column calls `noteMove`, which also withdraws the toast of
 * the move it replaces.
 */
import { dismissToast, showNotice, showUndoToast } from "./undoToast";
import type { BoardColumn } from "./boardColumnApi";

const COLUMN_NAME: Record<BoardColumn, string> = {
  backlog: "Backlog",
  in_progress: "In progress",
  done: "Done",
};

const generation = new Map<string, number>();
const toastOf = new Map<string, number>();

/** The newest move of a card, 0 when it has not been moved in this visit. */
export function currentMove(taskId: string): number {
  return generation.get(taskId) ?? 0;
}

export function noteMove(taskId: string): number {
  const next = currentMove(taskId) + 1;
  generation.set(taskId, next);
  const toast = toastOf.get(taskId);
  if (toast !== undefined) dismissToast(toast);
  toastOf.delete(taskId);
  return next;
}

function clip(title: string): string {
  return title.length > 40 ? `${title.slice(0, 39)}…` : title;
}

export function offerMoveUndo(opts: {
  taskId: string;
  title: string;
  /** The value `noteMove` returned for this move. */
  move: number;
  to: BoardColumn;
  /** Where the card is right now; `null` when it cannot be read. */
  currentColumn: () => Promise<BoardColumn | null>;
  undo: () => unknown;
}): void {
  const { taskId, move, to } = opts;
  const stale = () => generation.get(taskId) !== move;
  // A newer move started while this one was in flight: nothing to offer.
  if (stale()) return;
  const toast = showUndoToast({
    message: `Moved “${clip(opts.title)}” to ${COLUMN_NAME[to]}`,
    onUndo: () => {
      const failed = () => void showNotice("Undo failed. The task was not moved back.");
      void opts.currentColumn().then((column) => {
        if (stale() || column !== to) {
          showNotice("Not undone: the task has moved since.");
          return;
        }
        noteMove(taskId);
        return opts.undo();
      }).catch(failed);
    },
  });
  toastOf.set(taskId, toast);
}
