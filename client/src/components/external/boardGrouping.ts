/*
 * Group tasks into their board columns, shared by the desktop columns and the
 * phone's one-column view.
 */
import { resolveBoardColumn, type BoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask } from "../../lib/externalApi";
import { sortTasksByLastModifiedDesc } from "../../lib/taskSort";

/**
 * Each column is ordered newest-modified first. Sorting the whole list ONCE up
 * front then bucketing works because the `for…of` push preserves the sorted
 * order per column — the shared comparator (lib/taskSort) is the SAME one the
 * List view's default order uses, so the two views agree card-for-card. There is
 * no manual within-column reordering on the board (DnD only moves cards BETWEEN
 * columns), so a strict time sort clobbers no user layout.
 */
export function groupByColumn(tasks: ExternalTask[]): Record<BoardColumn, ExternalTask[]> {
  const out: Record<BoardColumn, ExternalTask[]> = {
    backlog: [],
    in_progress: [],
    done: [],
  };
  for (const t of sortTasksByLastModifiedDesc(tasks)) out[resolveBoardColumn(t)].push(t);
  return out;
}
