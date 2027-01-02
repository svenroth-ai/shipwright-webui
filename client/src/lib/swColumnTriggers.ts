/*
 * swColumnTriggers.ts — the one place that says what a drop of a Shipwright 2.0
 * change card into a board column sets off. The drag moves the column and reads
 * this table; nothing else of the drag knows an action.
 *
 * It holds the triggers the board has for a 1.0 card, as 2.0 card actions:
 *   into Done    1.0 ends the session an assistant started   -> a change has none
 *   out of Done  1.0 reopens a closed task                   -> a change has no reopen
 *   Backlog, In Progress: 1.0 sets off nothing
 * so every entry is none.
 */
import type { BoardColumn } from "./boardColumnApi";

/** The actions a 2.0 change card has (hooks/useSwCardActions). */
export type SwColumnAction = "resume" | "stop";

export type SwColumnTriggers = Readonly<Record<BoardColumn, SwColumnAction | null>>;

export const SW_COLUMN_TRIGGERS: SwColumnTriggers = {
  backlog: null,
  in_progress: null,
  done: null,
};
