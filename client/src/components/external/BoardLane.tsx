/*
 * BoardLane — a phone/tablet lane above the board: a heading line that
 * collapses the whole lane, and its strips below (FR-01.38). Renders nothing
 * when the lane is hidden through the board filter.
 */
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { setLanePref, useBoardLanePrefs, type BoardLaneId } from "../../lib/boardLanePrefs";
import { useScrollHint } from "./useScrollHint";

interface Props {
  lane: BoardLaneId;
  title: string;
  count: number;
  testId: string;
  children: ReactNode;
}

export function BoardLane({ lane, title, count, testId, children }: Props) {
  const { collapsed, hidden } = useBoardLanePrefs()[lane];
  const { ref, more } = useScrollHint();
  if (hidden) return null;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section className="board-lane page-container" data-testid={testId} data-collapsed={collapsed}>
      <button
        type="button"
        className="board-lane-head"
        aria-expanded={!collapsed}
        onClick={() => setLanePref(lane, { collapsed: !collapsed })}
        data-testid={`${testId}-collapse`}
      >
        <Chevron size={16} aria-hidden="true" />
        <span>{title}</span>
        <span className="board-lane-count">{count}</span>
      </button>
      {!collapsed && (
        <div className="board-lane-body" ref={ref} data-more={more || undefined}>
          {children}
        </div>
      )}
    </section>
  );
}
