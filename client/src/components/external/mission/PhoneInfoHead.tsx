/*
 * PhoneInfoHead — what the phone layout's Info tab shows above the shared info
 * sidebar (FR-01.38): project, watcher, Grade · Tests · Serves, Ship's Log, what
 * this is and its artifacts. While a file or document is open it is only the way
 * back. A fragment: the cards are direct children of `.task-phone-info`.
 */
import { Link } from "react-router-dom";
import { BookOpen, ChevronLeft } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import type { MissionLiveModel } from "../../../hooks/useMissionLive";
import type { ArtifactDescriptor } from "../../../lib/missionContextApi";
import { isReadOnlyTask } from "../../../lib/swBoard";
import { useStandaloneView } from "../../../lib/standaloneView";
import { useWidthClass } from "../../../hooks/useWidthClass";
import { ProjectChipMenu } from "../ProjectChipMenu";
import { WatchedByControl } from "../WatchedByControl";
import { Instruments } from "./Instruments";
import { MissionLeftPanel } from "./MissionLeftPanel";
import { SHIPS_LOG_ROUTE } from "./MissionTabRow";

interface Props {
  task: ExternalTask;
  rail: {
    model: MissionLiveModel;
    activeNodeKey: string | null;
    onNodeClick: (key: string) => void;
    artifacts: ArtifactDescriptor[] | null;
    runLive: boolean;
  };
  viewing: boolean;
  /** The Info tab is on screen. */
  shown: boolean;
  onBack: () => void;
}

export function PhoneInfoHead({ task, rail, viewing, shown, onBack }: Props) {
  const standalone = useStandaloneView();
  // A tablet in this layout shows Grade · Tests · Serves and Shiplog in its header, and no project pill: a task is moved from its menu.
  const headerHasThem = useWidthClass() !== "compact";
  const readOnly = isReadOnlyTask(task);
  if (viewing) {
    return (
      <button type="button" className="task-viewer-back compact-tab-surface" data-testid="info-viewer-back" onClick={onBack}>
        <ChevronLeft size={18} aria-hidden="true" />
        Info
      </button>
    );
  }
  return (
    <>
      <div className="task-phone-chips compact-tab-surface">
        {!headerHasThem && !readOnly && <ProjectChipMenu task={task} />}
        {shown && !readOnly && <WatchedByControl key={task.taskId} taskId={task.taskId} placement="panel" />}
      </div>
      {!headerHasThem && (
        <div className="task-phone-instruments compact-tab-surface">
          <Instruments task={task} />
          {!standalone && (
            <Link to={SHIPS_LOG_ROUTE} className="task-phone-log" data-testid="mission-open-ships-log">
              <BookOpen size={14} aria-hidden="true" />
              Shiplog
            </Link>
          )}
        </div>
      )}
      <MissionLeftPanel {...rail} part="about" description={task.description?.trim() || null} />
    </>
  );
}
