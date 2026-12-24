/*
 * FilesTerminalSides — the left and right cards of the Files & Terminal row
 * (mission-desktop-style-v2 V8). Both REUSE the Mission tab's components: the
 * left card is the shared flat FolderTree (+ row context menu), the right card
 * is the shared MissionInfoSidebar with the segments Info | Viewer. Their
 * heads are the shared 46px `.ft-head` band; the terminal in the middle is
 * composed by the page and untouched. A tablet without room for the file column
 * shows the tree as a "Files" tab of the right card; a phone shows the right
 * card as the file viewer, with a way back to the tree.
 */
import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import type { ExternalTask } from "../../lib/externalApi";
import type { ViewerTarget } from "../../lib/viewerTarget";
import { UNASSIGNED_PROJECT_ID } from "../../lib/projectIds";
import { useProject } from "../../hooks/useProjects";
import { FolderTree } from "./FolderTree";
import { useFocusMode } from "./focus-mode-context";
import { useMissionAgents } from "../../hooks/useMissionAgents";
import { useRegisterAgentsWindow } from "./agentsWindowSlot";
import { AgentsDock } from "./mission/AgentsDock";
import { MissionInfoSidebar } from "./mission/MissionInfoSidebar";
import type { RightSegment } from "./compactPane";

interface FilesCardProps {
  task: ExternalTask;
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

export function FilesCard(props: FilesCardProps) {
  // One tree on screen: the right card carries it while there is no file column.
  const { filesInRight } = useFocusMode();
  return filesInRight ? null : <FilesTree {...props} />;
}

function FilesTree({ task, selectedPath, onSelect }: FilesCardProps) {
  const unassigned = task.projectId === UNASSIGNED_PROJECT_ID;
  const project = useProject(unassigned ? "" : task.projectId).data;
  return (
    <section className="ft-card ft-files flex h-full min-h-0 flex-col" data-testid="task-detail-files">
      <FolderTree
        headBand
        projectId={task.projectId}
        selectedPath={selectedPath}
        onSelect={onSelect}
        projectRoot={project?.path ?? null}
      />
    </section>
  );
}

interface ViewCardProps {
  task: ExternalTask;
  compact: boolean;
  /** False while the Files & Terminal tab is not the one on screen. */
  visible: boolean;
  /** The chat beside this card is on screen while the card itself may not be (a phone shows one pane). */
  chatOnScreen?: boolean;
  segment: RightSegment;
  onSegmentChange: (segment: RightSegment) => void;
  request: { target: ViewerTarget; nonce: number } | null;
  onActivePathChange: (path: string | null) => void;
  selectedPath: string | null;
  onSelect: (path: string) => void;
  /** Phone: back from the viewer to the file list. */
  onBack: () => void;
}

export function ViewCard({ task, compact, visible, chatOnScreen = false, segment, onSegmentChange, request, onActivePathChange, selectedPath, onSelect, onBack }: ViewCardProps) {
  const { viewer, sidebar, filesInRight } = useFocusMode();
  const files = filesInRight ? <FilesTree task={task} selectedPath={selectedPath} onSelect={onSelect} /> : undefined;
  // The Environment card's "Agents" pill (shared Info sidebar) needs its own controller here; no chat cards in this tab.
  // The window is wanted by this card's pill and by the chat above its message field.
  const agentsHost = visible || chatOnScreen;
  const agents = useMissionAgents(agentsHost ? task.taskId : null, task.state); // no scan for a tab nobody sees
  useRegisterAgentsWindow("home", agents.openForFresh, agentsHost); // the chat above the message field opens this window
  const closeAgents = agents.setOpen;
  useEffect(() => { if (!agentsHost) closeAgents(false); }, [agentsHost, closeAgents]); // a window never outlives its tab
  // Tablet hides the card through the viewer toggle; desktop through the sidebar collapse.
  const onCollapse = viewer.available ? viewer.toggle : sidebar.available ? sidebar.toggle : undefined;
  // Whether the card is on screen; with neither toggle (the enlarged chat) there is no panel to put anything in.
  const panel = viewer.available ? { open: viewer.open, keep: viewer.keep } : sidebar.available ? { open: !sidebar.collapsed, keep: sidebar.keep } : undefined;
  return (
    <aside className="ft-card ft-view flex h-full min-h-0 flex-col" data-testid="task-detail-viewer">
      {compact && (
        <button type="button" className="task-viewer-back" data-testid="viewer-back" onClick={onBack}>
          <ChevronLeft size={18} aria-hidden="true" />
          Files
        </button>
      )}
      <MissionInfoSidebar
        task={task}
        compact={compact}
        visible={visible}
        request={request}
        embed={{ segment: compact ? "viewer" : segment, onSegmentChange, files, headless: compact, onCollapse, onActivePathChange, open: panel?.open, onKeepOpen: panel?.keep }}
        agents={agents}
      />
      <AgentsDock task={task} controller={agents} />
    </aside>
  );
}
