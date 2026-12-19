/*
 * MissionTabRow — the `.mc-tabrow` of Mission Control (A13, FR-01.57).
 *
 * Left: the segmented Mission | Files & Terminal switch (MissionSegmented). It
 * REPLACES the plain-button switch A11 inlined in TaskDetailPage; the testids
 * (`mission-tab-mission` / `mission-tab-files`) are preserved verbatim so every
 * A11/A12/visual spec keeps resolving. Right: a secondary glass "Open Ship's Log"
 * link. The Ship's Log surface is A15/A16; until it lands the link routes to
 * the existing projects page — never a dead button (AC4).
 *
 * Files & Terminal stays the mount-default view (A11); the Mission tab is opt-in.
 * Flipping the default would break the ~50 terminal/replay specs + the CI smoke
 * gate + auto-launch, so this iterate keeps the default and does NOT re-point it.
 */

import { useTaskViewContext } from "../../../contexts/TaskViewContext";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";

import { MissionSegmented, type SegmentOption } from "./MissionSegmented";
import { useMissionContext } from "../../../hooks/useMissionContext";
import { useStandaloneView } from "../../../lib/standaloneView";
import { useTaskDetailLayout } from "../../../hooks/useTaskDetailLayout";
import type { ExternalTask } from "../../../lib/externalApi";
import { ProjectChipMenu } from "../ProjectChipMenu";
import { WatchedByControl } from "../WatchedByControl";

export type MissionTab = "mission" | "files";

/** Until A15/A16 build the Ship's Log, its link resolves to the projects surface. */
export const SHIPS_LOG_ROUTE = "/projects";

/** The second option names what the centre pane is: "Files & Chat" only once the view is decided as chat (the default page never shows it, not even while the setting loads). */
const tabsFor = (chat: boolean): SegmentOption<MissionTab>[] => [
  { value: "mission", label: "Mission", testId: "mission-tab-mission" },
  { value: "files", label: chat ? "Files & Chat" : "Files & Terminal", testId: "mission-tab-files" },
];

interface Props {
  value: MissionTab;
  onChange: (value: MissionTab) => void;
  /** The Mission tab is hidden while selected: show Files, saving nothing. */
  onHidden?: () => void;
  /**
   * S1 (AC4) — used to ask the resolver whether this project should have a
   * Mission tab at all. A VALIDATED custom-actions project gets only Files &
   * Terminal. Optional so existing callers/tests render unchanged.
   */
  taskId?: string | null;
  /** Tablet: the header has no breadcrumb, so the project chip sits here. */
  task?: ExternalTask;
}

export function MissionTabRow({ value, onChange, onHidden, taskId, task }: Props) {
  const context = useMissionContext(taskId);
  const standaloneView = useStandaloneView();
  const TABS = tabsFor(useTaskViewContext().view === "chat");
  // In the phone layout "Watched by" and the project are in the Info view.
  const { phone, tablet } = useTaskDetailLayout();

  // Hide ONLY on an explicit `false` from the resolver: while the query is
  // loading, or if it fails, the tab stays — hiding a useful tab on an unknown
  // or ambiguous answer is the worse failure (CONTRACT §4, Review-2 GPT #12).
  const hideMission = context.data?.missionTabVisible === false;

  // If the tab is hidden while it happens to be the active view, fall back to
  // Files & Terminal rather than rendering an empty pane.
  useEffect(() => {
    if (!hideMission || value !== "mission") return;
    if (onHidden) onHidden();
    else onChange("files");
  }, [hideMission, value, onChange, onHidden]);

  return (
    <div
      className="mc-tabrow flex-shrink-0 gap-2 px-2 py-1.5 md:gap-3 md:px-8 md:py-1"
      data-testid="mission-tabrow"
    >
      <MissionSegmented
        options={hideMission ? TABS.filter((t) => t.value !== "mission") : TABS}
        value={value}
        onChange={onChange}
        ariaLabel="Task detail view"
      />
      <span className="grow" aria-hidden="true" />
      {task && tablet ? <ProjectChipMenu task={task} /> : null}
      {taskId && !phone ? <WatchedByControl key={taskId} taskId={taskId} placement="row" /> : null}
      {!standaloneView && (
      <Link
        to={SHIPS_LOG_ROUTE}
        className="btn-glass compact-tab-surface mobile-light-link inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[var(--body)] shadow-sm transition hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent,#0E7A6B)] md:px-3 md:text-[13px] lg:min-h-9"
        data-testid="mission-open-ships-log"
        title="The project's logbook — every run, the accumulated proof"
      >
        <BookOpen size={14} aria-hidden="true" />
        Shiplog
      </Link>
      )}
    </div>
  );
}
