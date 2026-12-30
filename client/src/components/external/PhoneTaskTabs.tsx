/*
 * PhoneTaskTabs — Task Detail in the phone layout: Mission | Terminal | Files |
 * Info on the shared SegmentedControl (dark, part of the title bar), plus the
 * existing Expand-terminal control.
 * Test ids keep the historical names so the terminal E2E corpus still finds them.
 */
import { useEffect } from "react";

import { SegmentedControl, type Segment } from "../common/SegmentedControl";
import { useMissionContext } from "../../hooks/useMissionContext";
import type { PhoneTaskTab } from "../../hooks/useTaskDetailTabs";
import { useTaskViewContext } from "../../contexts/TaskViewContext";
import { TerminalExpandButton } from "./TerminalExpandButton";

const TABS: Segment<PhoneTaskTab>[] = [
  { value: "mission", label: "Mission", testId: "mission-tab-mission" },
  { value: "terminal", label: "Terminal", testId: "pane-tab-terminal" },
  { value: "files", label: "Files", testId: "pane-tab-left" },
  { value: "info", label: "Info", testId: "pane-tab-info" },
];

interface Props {
  taskId: string;
  value: PhoneTaskTab;
  onChange: (tab: PhoneTaskTab) => void;
  /** The Mission tab is hidden while selected: show Files, saving nothing. */
  onHidden: () => void;
  /** A Shipwright 2.0 change has no terminal and no files: Mission and Info. */
  missionOnly?: boolean;
}

export function PhoneTaskTabs({ taskId, value, onChange, onHidden, missionOnly }: Props) {
  // Same rule as MissionTabRow: hide Mission only on an explicit "no".
  const chat = useTaskViewContext().view === "chat";
  const hideMission = useMissionContext(taskId).data?.missionTabVisible === false;
  useEffect(() => {
    if (hideMission && value === "mission") onHidden();
  }, [hideMission, value, onHidden]);

  return (
    <div className="task-phone-tabs" data-testid="phone-task-tabs">
      <SegmentedControl
        options={(hideMission ? TABS.filter((t) => t.value !== "mission") : missionOnly ? TABS.filter((t) => t.value === "mission" || t.value === "info") : TABS).map((t) => (chat && t.value === "terminal" ? { ...t, label: "Chat" } : t))}
        value={value}
        onChange={onChange}
        label="Task views"
        tone="dark"
      />
      {!missionOnly && <TerminalExpandButton />}
    </div>
  );
}
