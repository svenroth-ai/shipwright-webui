/*
 * MissionPhoneBody — Mission on a phone (FR-01.38). Two of the four task tabs
 * come from here, with no sub-tabs:
 *
 *   Mission  where it stands, then the activity feed (or the design gate), then
 *            the agents.
 *   Info     everything to look up: project, watcher, Grade · Tests · Serves,
 *            Ship's Log, what this is, artifacts, environment, context, outputs. A file or document
 *            opens over it, with a way back.
 *
 * Both stay mounted, so opened viewer tabs survive switching between the two.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronLeft } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import type { MissionAgents } from "../../../hooks/useMissionAgents";
import type { MissionLiveModel } from "../../../hooks/useMissionLive";
import type { ArtifactDescriptor } from "../../../lib/missionContextApi";
import type { ViewerTarget } from "../../../lib/viewerTarget";
import { useStandaloneView } from "../../../lib/standaloneView";
import { ProjectChipMenu } from "../ProjectChipMenu";
import { WatchedByControl } from "../WatchedByControl";
import { Instruments } from "./Instruments";
import type { RightSegment } from "../compactPane";
import { AgentsPill } from "./AgentsPill";
import { MissionInfoSidebar, type SidebarDocs } from "./MissionInfoSidebar";
import { MissionLeftPanel } from "./MissionLeftPanel";
import { SHIPS_LOG_ROUTE } from "./MissionTabRow";

interface Props {
  view: "mission" | "info";
  task: ExternalTask;
  model: MissionLiveModel;
  artifacts: ArtifactDescriptor[] | null;
  runLive: boolean;
  activeNode: string | null;
  onNodeClick: (key: string) => void;
  /** The activity feed, or the design-gate card. */
  middle: ReactNode;
  agents: MissionAgents;
  request: { target: ViewerTarget; nonce: number } | null;
  docs: SidebarDocs;
}

export function MissionPhoneBody({ view, task, model, artifacts, runLive, activeNode, onNodeClick, middle, agents, request, docs }: Props) {
  const [segment, setSegment] = useState<RightSegment>("info");
  const standalone = useStandaloneView();
  const viewing = segment === "viewer";
  const rail = { model, activeNodeKey: activeNode, onNodeClick, artifacts, runLive };

  return (
    <>
      <div className="task-phone-mission" hidden={view !== "mission"} data-testid="mission-panel-activity">
        <MissionLeftPanel {...rail} part="state" />
        {middle}
        {agents.agents.length > 0 && (
          <div className="env-sec glass-card task-phone-agents">
            <AgentsPill controller={agents} />
          </div>
        )}
      </div>
      <div className="task-phone-info" data-viewing={viewing || undefined} hidden={view !== "info"} data-testid="mission-panel-info">
        {viewing ? (
          <button type="button" className="task-viewer-back compact-tab-surface" data-testid="info-viewer-back" onClick={() => setSegment("info")}>
            <ChevronLeft size={18} aria-hidden="true" />
            Info
          </button>
        ) : (
          <>
            <div className="task-phone-chips compact-tab-surface">
              <ProjectChipMenu task={task} />
              {view === "info" && <WatchedByControl key={task.taskId} taskId={task.taskId} placement="panel" />}
            </div>
            <div className="task-phone-instruments compact-tab-surface">
              <Instruments task={task} />
              {!standalone && (
                <Link to={SHIPS_LOG_ROUTE} className="task-phone-log" data-testid="mission-open-ships-log">
                  <BookOpen size={14} aria-hidden="true" />
                  Shiplog
                </Link>
              )}
            </div>
            <MissionLeftPanel {...rail} part="about" description={task.description?.trim() || null} />
          </>
        )}
        <MissionInfoSidebar
          key={task.taskId}
          task={task}
          compact
          visible={view === "info"}
          request={request}
          embed={{ segment, onSegmentChange: setSegment, headless: true }}
          agents={agents}
          docs={docs}
        />
      </div>
    </>
  );
}
