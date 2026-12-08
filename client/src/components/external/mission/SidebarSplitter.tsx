/*
 * SidebarSplitter — the drag / keyboard handle left of the Mission info sidebar
 * (moved out of MissionInfoSidebar unchanged). The width is committed (and
 * persisted) once, on release; `onLiveWidth` follows the drag.
 */
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { SIDEBAR_MAX, SIDEBAR_MIN, clampSidebarWidth } from "../../../hooks/useMissionSidebar";

interface Props {
  width: number;
  liveWidth: number | null;
  onLiveWidth: (width: number | null) => void;
  onCommit: (width: number) => void;
}

export function SidebarSplitter({ width, liveWidth, onLiveWidth, onCommit }: Props) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const dragW = useRef<number | null>(null);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, w: width };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const endDrag = () => {
    if (dragW.current !== null) onCommit(dragW.current);
    drag.current = null;
    dragW.current = null;
    onLiveWidth(null);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0) return endDrag();
    if (!drag.current) return;
    dragW.current = clampSidebarWidth(drag.current.w + (drag.current.x - e.clientX));
    onLiveWidth(dragW.current);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") onCommit(width + 10);
    else if (e.key === "ArrowRight") onCommit(width - 10);
    else if (e.key === "Home") onCommit(SIDEBAR_MIN);
    else if (e.key === "End") onCommit(SIDEBAR_MAX);
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize info sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={liveWidth ?? width}
      tabIndex={0}
      className="mc-side-split"
      data-testid="mission-side-splitter"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={onKey}
    />
  );
}
