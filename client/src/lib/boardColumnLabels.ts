/*
 * The board column names of the phone and tablet surfaces (FR-01.38): column
 * switch, list headings, the phone's Move sheet and the Undo message. The
 * desktop card menu keeps its own wording.
 */
import type { BoardColumn } from "./boardColumnApi";

export const BOARD_COLUMN_LABEL: Record<BoardColumn, string> = {
  backlog: "Backlog",
  in_progress: "In progress",
  done: "Done",
};
