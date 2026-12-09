import { Skeleton } from "../common/Skeleton";
import { useWidthClass } from "../../hooks/useWidthClass";

/*
 * BoardSkeleton - what the Task Board shows while its tasks load (FR-01.64): a
 * stack of card-sized blocks, as in the prototype. On the phone it sits in the
 * column pane's box; elsewhere in the page container, level with the lanes.
 */
export function BoardSkeleton() {
  const compact = useWidthClass() === "compact";
  return compact ? (
    <div className="phone-board-pane" data-testid="board-skeleton" aria-busy="true">
      <Skeleton rows={4} label="Loading tasks" testId="board-skeleton-stack" />
    </div>
  ) : (
    <div className="page-container w-full pt-6 pb-8" data-testid="board-skeleton" aria-busy="true">
      <Skeleton rows={4} label="Loading tasks" testId="board-skeleton-stack" />
    </div>
  );
}
