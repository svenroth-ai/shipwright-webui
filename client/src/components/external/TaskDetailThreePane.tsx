/* Resizable three-pane layout shell. Phone mode keeps every pane mounted and
 * shows one at a time (the page's PhoneTaskTabs picks it); tablet mode uses the
 * fixed column plan of useTaskDetailLayout and never writes the saved widths. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Panel, PanelGroup, type ImperativePanelHandle } from "react-resizable-panels";

import {
  useThreePaneLayout,
  LEFT_MIN,
  LEFT_MAX,
  RIGHT_MIN,
  RIGHT_MAX,
  COLLAPSED_LEFT_PX,
} from "../../hooks/useThreePaneLayout";
import {
  TABLET_LEFT_PX,
  TABLET_RIGHT_PX,
  tabletColumnPlan,
  useTaskDetailLayout,
} from "../../hooks/useTaskDetailLayout";
import { PaneSplitter, SPLITTER_GUTTER_PX } from "./PaneSplitter";
import { useSplitterKeydown } from "./useSplitterKeydown";
import { FocusModeContext } from "./focus-mode-context";
import { compactPaneA11y, type PaneId } from "./compactPane";

interface Props {
  left: ReactNode;
  center: ReactNode;
  right: ReactNode;
  /** Container px width; tests pass a deterministic value. */
  containerWidth?: number;
  /** Phone: the one pane on screen. */
  activePane?: PaneId;
  /** Bumped by the page whenever the user opens a file; summons the (otherwise
   *  hidden) right card on a tablet and on a collapsed desktop. */
  viewerRequestKey?: number;
  /** False while the row is hidden (Mission / Info): it cannot be measured then. */
  visible?: boolean;
}

export function TaskDetailThreePane({
  left,
  center,
  right,
  containerWidth,
  activePane: resolvedPane = "center",
  viewerRequestKey = 0,
  visible = true,
}: Props) {
  const layout = useThreePaneLayout();
  const { phone: compact, tablet } = useTaskDetailLayout();
  // Tablet: the right card follows the column plan until the user asks (transient,
  // never written to the persisted `rightCollapsed` desktop preference).
  const [tabletRightChoice, setTabletRightChoice] = useState<boolean | null>(null);
  const lastViewerRequest = useRef(viewerRequestKey);
  useEffect(() => {
    if (viewerRequestKey === lastViewerRequest.current) return;
    lastViewerRequest.current = viewerRequestKey;
    if (tablet) setTabletRightChoice(true);
    // Desktop: opening a file reveals a collapsed right card so the file is never invisible.
    else if (!compact && layout.rightCollapsed) layout.toggleRightCollapsed();
  }, [viewerRequestKey, tablet, compact, layout.rightCollapsed, layout.toggleRightCollapsed]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(
    containerWidth ?? 1280,
  );

  // Layout effect, re-run when the row is shown: the real width is known before
  // the paint, so a tablet never flashes stale columns (or resizes the pty twice).
  useLayoutEffect(() => {
    if (containerWidth !== undefined) {
      setMeasuredWidth(containerWidth);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const readWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setMeasuredWidth(w);
    };
    readWidth();
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(readWidth)
      : null;
    if (ro) ro.observe(el);
    return () => {
      if (ro) ro.disconnect();
    };
  }, [containerWidth, visible]);

  // Translate px layout to panel percentages; focus mode hides both sides at 0.
  const maxed = layout.maximized;
  const plan = tablet ? tabletColumnPlan(measuredWidth, SPLITTER_GUTTER_PX) : null;
  const filesInRight = plan?.filesInRight ?? false;
  // A new column plan (rotation, resize) starts from its own default again.
  const planKey = plan ? `${plan.filesInRight}:${plan.rightStartsOpen}` : "";
  const [choiceKey, setChoiceKey] = useState(planKey);
  if (choiceKey !== planKey) {
    setChoiceKey(planKey);
    setTabletRightChoice(null);
  }
  const tabletRightOpen = tabletRightChoice ?? plan?.rightStartsOpen ?? false;
  // The tablet columns are fixed: a desktop "collapsed" choice does not apply.
  const effLeftCollapsed = maxed || filesInRight || (!tablet && layout.leftCollapsed);
  const effRightCollapsed = maxed || (tablet ? !tabletRightOpen : layout.rightCollapsed);
  const hideLeftSplitter = compact || maxed || filesInRight;
  // No room beside the terminal: the opened card lies over it and the terminal keeps its width.
  const overlayRight = !!plan && !plan.rightStartsOpen && !effRightCollapsed;
  const hideRightSplitter = compact || maxed || overlayRight || (tablet && !tabletRightOpen);
  // Panel percentages apply to the width LEFT OVER by the visible gutter handles.
  const gutters = (hideLeftSplitter ? 0 : 1) + (hideRightSplitter ? 0 : 1);
  const total = Math.max(measuredWidth, 600) - gutters * SPLITTER_GUTTER_PX;
  const noLeft = maxed || filesInRight;
  const leftPx = noLeft
    ? 0
    : tablet
      ? TABLET_LEFT_PX
      : layout.leftCollapsed ? COLLAPSED_LEFT_PX : layout.leftWidth;
  const rightPx = effRightCollapsed || overlayRight ? 0 : tablet ? TABLET_RIGHT_PX : layout.rightWidth;
  const leftPct = noLeft ? 0 : clampPct((leftPx / total) * 100, 3, 50);
  const rightPct = clampPct((rightPx / total) * 100, 0, 50);
  const centerPct = Math.max(10, 100 - leftPct - rightPct);

  // Compact keeps the SAME PanelGroup mounted; inactive panes resize to 0%.
  const sizes = compact
    ? {
        left: resolvedPane === "left" ? 100 : 0,
        center: resolvedPane === "center" ? 100 : 0,
        right: resolvedPane === "right" ? 100 : 0,
      }
    : { left: leftPct, center: centerPct, right: rightPct };

  const leftRef = useRef<ImperativePanelHandle | null>(null);
  const centerRef = useRef<ImperativePanelHandle | null>(null);
  const rightRef = useRef<ImperativePanelHandle | null>(null);

  // The library does not sync external size changes; its registry warms after commit.
  useEffect(() => {
    if (compact) return; // compact sizing is owned by the tab effect below
    try {
      leftRef.current?.resize(leftPct);
    } catch {
      /* registry not ready yet — next effect cycle will resolve it. */
    }
    try {
      rightRef.current?.resize(rightPct);
    } catch {
      /* registry not ready yet */
    }
  }, [compact, leftPct, rightPct]);

  // Resize rather than unmount so the embedded terminal survives.
  useEffect(() => {
    if (!compact) return;
    try {
      leftRef.current?.resize(sizes.left);
    } catch {
      /* registry not ready yet */
    }
    try {
      centerRef.current?.resize(sizes.center);
    } catch {
      /* registry not ready yet */
    }
    try {
      rightRef.current?.resize(sizes.right);
    } catch {
      /* registry not ready yet */
    }
  }, [compact, sizes.left, sizes.center, sizes.right]);

  const handleLeftDrag = (sizePct: number) => {
    // Compact and maximize are transient; never persist their widths.
    if (compact || tablet || layout.leftCollapsed || maxed) return;
    layout.setLeftWidth((sizePct / 100) * total);
  };
  const handleRightDrag = (sizePct: number) => {
    if (compact || tablet || layout.rightCollapsed || maxed) return;
    layout.setRightWidth((sizePct / 100) * total);
  };

  const toggleTabletViewer = useCallback(
    () => setTabletRightChoice(!tabletRightOpen),
    [tabletRightOpen],
  );
  const { leftSplitterKeydown, rightSplitterKeydown } = useSplitterKeydown({
    layout,
    tablet,
    toggleTabletViewer,
  });

  // Bridge maximize to the middle head's control (rendered here as a descendant).
  const focus = useMemo(
    () => ({
      maximized: maxed,
      toggle: layout.toggleMaximized,
      viewer: {
        available: tablet && !maxed,
        open: tabletRightOpen,
        toggle: toggleTabletViewer,
      },
      filesInRight,
      // Desktop right-card collapse (the sidebar's own hide button + the head toggle to bring it back).
      sidebar: {
        available: !tablet && !compact && !maxed,
        collapsed: layout.rightCollapsed,
        toggle: layout.toggleRightCollapsed,
      },
    }),
    [maxed, layout.toggleMaximized, layout.rightCollapsed, layout.toggleRightCollapsed, tablet, compact, tabletRightOpen, toggleTabletViewer, filesInRight],
  );

  return (
    <FocusModeContext.Provider value={focus}>
    <div
      ref={containerRef}
      className={
        compact
          ? "flex h-full min-h-0 w-full flex-col"
          : "flex h-full min-h-0 w-full"
      }
      data-testid="three-pane-root"
      data-compact={compact || undefined}
      data-maximized={maxed || undefined}
    >
      <PanelGroup
        direction="horizontal"
        className={compact ? "min-h-0 w-full flex-1" : "h-full w-full"}
      >
        <Panel
          {...compactPaneA11y(compact, resolvedPane, "left")}
          ref={leftRef}
          defaultSize={sizes.left}
          minSize={compact || noLeft ? 0 : 3}
          maxSize={compact ? 100 : 50}
          onResize={handleLeftDrag}
          data-testid="pane-left"
          data-collapsed={effLeftCollapsed || undefined}
          className="h-full min-h-0 overflow-hidden"
        >
          {left}
        </Panel>
        <PaneSplitter
          hidden={hideLeftSplitter}
          fixed={tablet}
          // Nothing to do here on a tablet (the right one still toggles with Enter).
          outOfTabOrder={tablet}
          testId="splitter-left"
          ariaValueMin={LEFT_MIN}
          ariaValueMax={LEFT_MAX}
          ariaValueNow={tablet ? TABLET_LEFT_PX : layout.leftWidth}
          ariaLabel="Resize folder tree pane"
          onKeyDown={leftSplitterKeydown}
        />
        <Panel
          {...compactPaneA11y(compact, resolvedPane, "center")}
          ref={centerRef}
          defaultSize={sizes.center}
          minSize={compact ? 0 : 20}
          data-testid="pane-center"
          className="h-full min-h-0 overflow-hidden"
        >
          {center}
        </Panel>
        <PaneSplitter
          hidden={hideRightSplitter}
          fixed={tablet}
          testId="splitter-right"
          ariaValueMin={RIGHT_MIN}
          ariaValueMax={RIGHT_MAX}
          ariaValueNow={layout.rightWidth}
          ariaLabel="Resize smart viewer pane"
          onKeyDown={rightSplitterKeydown}
        />
        <Panel
          {...compactPaneA11y(compact, resolvedPane, "right")}
          ref={rightRef}
          defaultSize={sizes.right}
          minSize={0}
          maxSize={compact ? 100 : 50}
          onResize={handleRightDrag}
          data-testid="pane-right"
          data-collapsed={effRightCollapsed || undefined}
          // A closed tablet card has no width; keep its controls out of reach too.
          className={`h-full min-h-0 overflow-hidden${tablet && effRightCollapsed ? " invisible" : ""}${overlayRight ? " task-right-overlay" : ""}`}
        >
          {right}
        </Panel>
      </PanelGroup>
    </div>
    </FocusModeContext.Provider>
  );
}

function clampPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
