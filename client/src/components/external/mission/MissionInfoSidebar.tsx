/*
 * MissionInfoSidebar — the Mission tab's right sidebar (M3, Smart Viewer
 * pattern): segments Info / Folders / Viewer, resizable + collapsible on
 * desktop with the layout remembered per browser. Folders reuses the task
 * detail's FolderTree; Viewer reuses SmartViewer. In compact mode the whole
 * card is the "Info" tab panel (no splitter / collapse).
 *
 * `embed` (V8) hosts the SAME component inside another shell: segments Info |
 * Viewer (plus Files when a tablet has no file column), the segment owned by the
 * host, the segmented control in the shared 46px `.ft-head` band, and opened
 * files as tabs above the viewer. The host owns width/collapse.
 *
 * `column` (tablet): a fixed width and a collapse state that is never persisted.
 *
 * `phone`: no head and no splitter, the segment owned by the host. Same tree as
 * the sidebar, so turning the device keeps the open viewer.
 */

import { isReadOnlyTask } from "../../../lib/swBoard";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PanelRightClose, PanelRightOpen } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useMissionSidebar, type MissionSidebarSegment } from "../../../hooks/useMissionSidebar";
import { UNASSIGNED_PROJECT_ID } from "../../../lib/projectIds";
import { docKeyOf, docTarget, type ViewerTarget } from "../../../lib/viewerTarget";
import { useSidebarViewerTabs } from "../../../hooks/useSidebarViewerTabs";
import { useProject } from "../../../hooks/useProjects";
import { FolderTree } from "../FolderTree";
import { SmartViewer } from "../SmartViewer";
import { ViewerTabBar } from "../SmartViewer/ViewerTabBar";
import type { MissionAgents } from "../../../hooks/useMissionAgents";
import { MissionInfoPanel } from "./MissionInfoPanel";
import { MissionSegmented } from "./MissionSegmented";
import { SidebarSplitter } from "./SidebarSplitter";
import { useStepPanel } from "../stepDetailSlot";
import type { RightSegment } from "../compactPane";
import { usePhoneSegmentCarry } from "../../../hooks/usePhoneSegmentCarry";

/** Hosted: host-owned segment, head band, no own splitter. */
export interface SidebarEmbed {
  segment: RightSegment;
  onSegmentChange: (segment: RightSegment) => void;
  /** The file tree, when the host has no column of its own for it. */
  files?: ReactNode;
  /** Phone: the page tabs replace the in-card segmented control. */
  headless?: boolean;
  /** Desktop/tablet: hides the card (the shell owns the collapsed state). */
  onCollapse?: () => void;
  /** Whether the card is on screen (the shell's collapse state; undefined: there is no panel). */
  open?: boolean;
  /** The card is only open for a chat step and the user goes on working in it: open it for good. */
  onKeepOpen?: () => void;
  /** Tree highlight: the project path of the viewer tab in front (null = none). */
  onActivePathChange?: (path: string | null) => void;
}

/** Mission documents (Spec, Tests, Run result ...) hosted as Viewer tabs: ONE viewer surface, no second panel. */
export interface SidebarDocs {
  /** A click on an artifact link / Run-result button; the nonce re-opens the same document. */
  request: { key: string; label: string; nonce: number } | null;
  /** Renders the document for a tab (null = it no longer exists). `close` closes that tab. */
  render: (key: string, close: () => void) => ReactNode;
  /** The document tab in front (null = a file or nothing): drives the left rail highlight. */
  onActiveChange: (key: string | null) => void;
}

interface Props {
  task: ExternalTask;
  compact: boolean;
  /** Compact: false while the Info tab is not the selected one. */
  visible?: boolean;
  /** Open a file in the Viewer from outside (chat chips): the nonce makes a repeat of the
   *  same target re-open the Viewer after the user switched away. */
  request?: { target: ViewerTarget; nonce: number } | null;
  embed?: SidebarEmbed;
  /** The Agents controller behind the Environment card's "Agents" pill (Mission: MissionBody's; Files & Terminal: its own). */
  agents?: MissionAgents;
  docs?: SidebarDocs;
  column?: { width: number; startsOpen: boolean };
  phone?: Pick<SidebarEmbed, "segment" | "onSegmentChange">;
}

const OPTIONS = [
  { value: "info" as const, label: "Info", testId: "mission-side-seg-info" },
  { value: "folders" as const, label: "Folders", testId: "mission-side-seg-folders" },
  { value: "viewer" as const, label: "Viewer", testId: "mission-side-seg-viewer" },
];
// Files & Terminal keeps its own test ids: both tabs stay mounted, so shared ids would collide.
const EMBED_OPTIONS = OPTIONS.filter((o) => o.value !== "folders").map((o) => ({
  ...o,
  testId: o.testId.replace("mission-side", "ft-side"),
}));
const EMBED_FILES_OPTIONS = [{ value: "folders" as const, label: "Files", testId: "ft-side-seg-files" }, ...EMBED_OPTIONS];

export function MissionInfoSidebar({ task, compact, visible = true, request = null, embed, agents, docs, column, phone }: Props) {
  const layout = useMissionSidebar();
  const embedRef = useRef(embed);
  embedRef.current = embed;
  const unassigned = task.projectId === UNASSIGNED_PROJECT_ID;
  const project = useProject(unassigned ? "" : task.projectId).data;
  const projectRoot = project?.path ?? null;
  const { target, setTarget, tabs, addTab, closeTab, open } = useSidebarViewerTabs();
  const [focusKey, setFocusKey] = useState(0);
  const [liveW, setLiveW] = useState<number | null>(null);
  const [columnOpen, setColumnOpen] = useState<boolean | null>(null);
  // Rotation changes the default; the choice made for the other one does not carry.
  const [columnDefault, setColumnDefault] = useState(column?.startsOpen);
  if (columnDefault !== column?.startsOpen) {
    setColumnDefault(column?.startsOpen);
    setColumnOpen(null);
  }
  // The selected chat step takes the Viewer while there is room for this panel beside the chat.
  const step = useStepPanel(embed ? "home" : "mission", embed ? !embed.headless && embed.open !== undefined : !phone && !compact);
  const collapsed = !step.shown && (column ? !(columnOpen ?? column.startsOpen) : layout.collapsed);
  const setCollapsed = (next: boolean) => (column ? setColumnOpen(!next) : layout.setCollapsed(next));

  const host = embed ?? phone;
  const setSeg = (s: MissionSidebarSegment) => {
    if (host) host.onSegmentChange(s === "folders" ? "files" : s);
    else layout.setSegment(s);
  };
  // The user goes on working in a panel that may be open for the step only: end the selection, keep the panel.
  const leaveStep = () => {
    if (!step.shown) return;
    step.dismiss();
    if (embed) embed.onKeepOpen?.();
    else setCollapsed(false);
  };
  // A file tab used while a step is shown: the Viewer stays in front, whatever segment is stored.
  const tabFromStep = () => { if (step.shown) setSeg("viewer"); leaveStep(); };
  const openTarget = (t: ViewerTarget) => {
    leaveStep();
    open(t);
    setSeg("viewer");
  };

  // Bring the Viewer up for a file or document opened from outside.
  const revealRef = useRef(() => {});
  revealRef.current = () => {
    if (host) return host.onSegmentChange("viewer");
    layout.setSegment("viewer");
    setCollapsed(false);
  };
  useEffect(() => {
    if (!request) return;
    step.dismiss();
    setTarget(request.target);
    addTab(request.target);
    setFocusKey(request.nonce);
    revealRef.current();
  }, [request]);
  // A Mission document opens as a tab of the SAME viewer (never in a second panel).
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const docRequest = docs?.request ?? null;
  useEffect(() => {
    if (!docRequest) return;
    step.dismiss();
    const t = docTarget(docRequest.key, docRequest.label);
    setTarget(t);
    addTab(t);
    revealRef.current();
  }, [docRequest]);
  const activeDoc = docKeyOf(target);
  useEffect(() => {
    docsRef.current?.onActiveChange(activeDoc);
  }, [activeDoc]);
  useEffect(() => {
    embedRef.current?.onActivePathChange?.(target && !target.outside && !target.docLabel ? target.path : null);
  }, [target]);

  usePhoneSegmentCarry(phone, { viewerOpen: layout.segment === "viewer" && target !== null, reveal: () => revealRef.current() });

  if (!embed && !compact && collapsed) {
    return (
      <button
        type="button"
        className="mc-side-rail"
        data-testid="mission-side-expand"
        aria-label="Show info sidebar"
        onClick={() => setCollapsed(false)}
      >
        <PanelRightOpen size={16} aria-hidden="true" />
      </button>
    );
  }

  // An unassigned task has no project root to browse (no Folders), but session files still open.
  const hasFiles = embed ? Boolean(embed.files) : !phone && !unassigned && !isReadOnlyTask(task); // a 2.0 change browses no files
  const options = embed
    ? hasFiles ? EMBED_FILES_OPTIONS : EMBED_OPTIONS
    : hasFiles ? OPTIONS : OPTIONS.filter((o) => o.value !== "folders");
  const stored: MissionSidebarSegment = !host ? layout.segment : host.segment === "files" ? "folders" : host.segment;
  const seg: MissionSidebarSegment = step.shown ? "viewer" : !hasFiles && stored === "folders" ? "info" : stored;
  const docLabels = Object.fromEntries(tabs.filter((t) => t.docLabel).map((t) => [t.path, t.docLabel as string]));
  const docNode = activeDoc !== null && target ? docs?.render(activeDoc, () => closeTab(target.path)) : null;
  const viewer = activeDoc !== null ? (
    <div className="mc-side-doc" data-testid="mission-side-doc">
      {docNode ?? <p className="env-empty" data-testid="mission-side-doc-gone">This document is no longer available.</p>}
    </div>
  ) : (
    <SmartViewer projectId={task.projectId} path={target?.path ?? null} sessionTaskId={target?.outside ? task.taskId : undefined} line={target?.line} focusKey={focusKey} />
  );
  // Opened files stay as tabs above the viewer, in BOTH hostings (Mission tab + Files & Terminal).
  const viewerWithTabs = (
    <>
      <ViewerTabBar
        paths={tabs.map((t) => t.path)}
        activePath={target?.path ?? null}
        onActivate={(p) => { tabFromStep(); setTarget(tabs.find((x) => x.path === p) ?? target); }}
        onClose={(p) => { tabFromStep(); closeTab(p); }}
        labels={docLabels}
      />
      {step.shown && <div ref={step.hostRef} className="chat-step-host flex min-h-0 flex-1 flex-col overflow-y-auto [&>*]:shrink-0" data-testid="chat-step-host" />}
      {/* The viewer stays mounted behind the step detail, so it returns as it was. */}
      <div className={step.shown ? "hidden" : "min-h-0 flex-1"}>{viewer}</div>
    </>
  );
  const segmented = (
    <MissionSegmented
      options={options}
      value={seg}
      onChange={(s) => { if (s !== "viewer") leaveStep(); setSeg(s); }}
      ariaLabel="Info sidebar sections"
      variant="ft-seg"
    />
  );

  if (embed) {
    return (
      <aside className="mc-side mc-side-embed" aria-label="Session info" data-testid="ft-side">
        {!embed.headless && (
          <div className="ft-head" data-testid="task-detail-viewer-head">
            {segmented}
            {embed.onCollapse && (
              <button type="button" className="mc-side-collapse" data-testid="ft-side-collapse" aria-label="Hide info sidebar" onClick={embed.onCollapse}>
                <PanelRightClose size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {visible && seg === "folders" && (
          <div className="mc-side-flush" data-testid="ft-side-body-files">
            {embed.files}
          </div>
        )}
        {visible && seg === "info" && (
          <div className="mc-side-body" data-testid="ft-side-body-info">
            <MissionInfoPanel task={task} onOpenOutput={openTarget} active={visible} agents={agents} />
          </div>
        )}
        {visible && seg === "viewer" && (
          <div className="mc-side-flush" data-testid="ft-side-body-viewer">
            {viewerWithTabs}
          </div>
        )}
      </aside>
    );
  }

  return (
    <>
      {!compact && !column && (
        <SidebarSplitter width={layout.width} liveWidth={liveW} onLiveWidth={setLiveW} onCommit={layout.setWidth} />
      )}
      <aside
        className={phone ? "mc-side mc-side-embed" : "mc-side"}
        style={compact ? undefined : { width: column?.width ?? liveW ?? layout.width }}
        aria-label="Session info"
        data-testid={phone ? "mission-phone-side" : "mission-side"}
      >
        {!phone && <div className="ft-head mc-side-head" data-testid="mission-side-head">
          {segmented}
          {!compact && (
            <button
              type="button"
              className="mc-side-collapse"
              data-testid="mission-side-collapse"
              aria-label="Hide info sidebar"
              onClick={() => { step.dismiss(); setCollapsed(true); }}
            >
              <PanelRightClose size={16} aria-hidden="true" />
            </button>
          )}
        </div>}
        <div className={seg === "viewer" ? "mc-side-flush" : "mc-side-body"} data-testid={`${phone ? "mission-phone-side" : "mission-side"}-body-${seg}`}>
          {seg === "info" && (visible || !phone) && <MissionInfoPanel task={task} onOpenOutput={openTarget} active={visible} agents={agents} />}
          {seg === "folders" && visible && (
            <FolderTree projectId={task.projectId} selectedPath={target?.outside ? null : (target?.path ?? null)} onSelect={(p) => openTarget({ path: p, outside: false })} projectRoot={projectRoot} label={project?.name ?? null} />
          )}
          {seg === "viewer" && visible && viewerWithTabs}
        </div>
      </aside>
    </>
  );
}
