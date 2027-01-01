/* Task-detail composition shell. The right card (MissionInfoSidebar, Info | Viewer)
 * owns the open-file tabs; this page only forwards tree picks as viewer requests
 * and mirrors the front tab's path back for the tree highlight. Regression guards: no chat composer (DO-NOT #3) and
 * no webui-side `claude --resume` (DO-NOT #5). */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";

import { useExternalTask } from "../hooks/useExternalTasks";
import { useTaskTranscript } from "../hooks/useTaskTranscript";
import { TaskDetailHeader } from "../components/external/TaskDetailHeader";
import { SwKeptLine } from "../components/common/SwRefreshingLine";
import { TaskDetailThreePane } from "../components/external/TaskDetailThreePane";
import { TaskCenterPane } from "../components/external/TaskCenterPane";
import { TaskViewContext } from "../contexts/TaskViewContext";
import { useTaskView } from "../hooks/useTaskView";
import { FilesCard, ViewCard } from "../components/external/FilesTerminalSides";
import { useTerminalFileOpen } from "../hooks/useTerminalFileOpen";
import type { ViewerTarget } from "../lib/viewerTarget";
import {
  LaunchCoordinatorProvider,
  useLaunchCoordinator,
} from "../contexts/LaunchCoordinatorContext";
import { parseMissionIntent, parseTerminalFocusIntent } from "../lib/taskDeepLink";
import { useTerminalFocusHotkey } from "../hooks/useTerminalFocusHotkey";
import { useTaskDetailLayout } from "../hooks/useTaskDetailLayout";
import { useTaskDetailTabs } from "../hooks/useTaskDetailTabs";
import { isSwTaskId } from "../lib/swBoard";
import { PhoneTaskTabs } from "../components/external/PhoneTaskTabs";
import type { RightSegment } from "../components/external/compactPane";

import type { EmbeddedTerminalHandle } from "../components/terminal/EmbeddedTerminal";
import { MissionBody } from "../components/external/mission/MissionBody";
import { MissionTabRow } from "../components/external/mission/MissionTabRow";
import { EditorHost } from "../components/external/SmartViewer/EditorHost";
import { ChatAppearanceProvider } from "../hooks/useChatAppearance";
import { ChatSlotProvider } from "../components/external/chatSlot";
import { StepSelectionProvider } from "../components/external/stepDetailSlot";
import { AgentsWindowProvider } from "../components/external/agentsWindowSlot";

export default function TaskDetailPage() {
  // Wrap the entire body in LaunchCoordinatorProvider so the auto-launch
  // pendingLaunch state is scoped to ONE page mount (ADR-068-A1 Decision
  // #17 — page-unmount cancels any in-flight pending launch).
  const { taskId } = useParams<{ taskId: string }>();
  return (
    <LaunchCoordinatorProvider scopeKey={taskId}>
      {/* The editor and the chat's one container outlive every layout switch of this page. */}
      <ChatSlotProvider scope={taskId}>
        <StepSelectionProvider scope={taskId}>
          <AgentsWindowProvider><EditorHost scope={taskId}><TaskDetailPageBody /></EditorHost></AgentsWindowProvider>
        </StepSelectionProvider>
      </ChatSlotProvider>
    </LaunchCoordinatorProvider>
  );
}
function TaskDetailPageBody() {
  const { taskId } = useParams<{ taskId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { data: task, error } = useExternalTask(taskId);
  // A Shipwright 2.0 change is only shown: the Mission view, with no transcript, terminal or files behind it.
  const sw = isSwTaskId(taskId);
  const transcript = useTaskTranscript(sw ? null : (taskId ?? null));
  const [activePath, setActivePath] = useState<string | null>(null);
  const [viewerRequest, setViewerRequest] = useState<{ target: ViewerTarget; nonce: number } | null>(null);
  const [rightSegment, setRightSegment] = useState<RightSegment>("info");
  const coord = useLaunchCoordinator();
  const { phone, tablet } = useTaskDetailLayout();
  // Wide: Mission | Files & Terminal. Phone: Mission | Terminal | Files | Info.
  // Files & Terminal stays the mount-default (CI smoke gate, auto-launch).
  const tabs = useTaskDetailTabs(phone, taskId);
  const { setMissionTab, showTerminal, showLinkedMission, setActivePane } = tabs;
  const missionTab = sw ? "mission" : tabs.missionTab; // shown, never saved: the next 1.0 task opens as before
  const taskView = useTaskView(sw ? undefined : task, showTerminal); // decided once per mount and task (FR-01.86, E-9, E-10); showTerminal is the tab that holds the chat (E-14)
  const terminalRef = useRef<EmbeddedTerminalHandle | null>(null);
  // Phone and tablet: once shown, Mission stays mounted (hidden), so turning
  // the device or switching tabs keeps its opened documents.
  const missionShown = missionTab === "mission" || tabs.infoOpen;
  const [missionKeptFor, setMissionKeptFor] = useState<string | null>(null);
  if ((phone || tablet) && missionShown && taskId && missionKeptFor !== taskId) setMissionKeptFor(taskId);
  const mountMission = missionShown || ((phone || tablet) && missionKeptFor === taskId);
  // ADR-068-A1: when a pendingLaunch is dispatched (by TaskDetailHeader's
  // CTA), flip to the Terminal tab + mark a focus pending. The
  // EmbeddedTerminal then consumes pendingLaunch via context, awaits
  // the prompt-readiness handshake, and writes commands[shellKind]+"\r"
  // over the WS — replacing the old `webui:launch-copied` window-event
  // round-trip.
  const [pendingFocus, setPendingFocus] = useState(false);
  useEffect(() => {
    if (!coord.pendingLaunch) return;
    // A launch auto-executes in the embedded terminal — surface the Files &
    // Terminal tab so the pty is visible (a no-op unless the user is on Mission).
    showTerminal();
    setPendingFocus(true);
  }, [coord.pendingLaunch, showTerminal]);

  // iterate-2026-05-18-inbox-terminal-prompts — Inbox-origin navigation
  // carries `{ focusTerminal: true }` in React-Router nav state (set by
  // the InboxPage cards). On arrival, force the Terminal tab + mark a
  // pending focus so `handleTerminalReady` focuses xterm once the WS
  // reports ready — the same path the auto-launch CTA uses, and it
  // composes cleanly with `pendingLaunch` (both just set `pendingFocus`).
  // Ref-guarded against re-renders; the nav state is then cleared
  // (replace:true) so an F5 reload / back-forward to this same history
  // entry does not re-snap focus (external review gemini-1 + openai-1).
  const inboxFocusConsumedRef = useRef(false);
  useEffect(() => {
    if (inboxFocusConsumedRef.current) return;
    const navState = location.state as { focusTerminal?: boolean } | null;
    if (navState?.focusTerminal !== true) return;
    inboxFocusConsumedRef.current = true;
    showTerminal();
    setPendingFocus(true);
    navigate(`${location.pathname}${location.search}`, { replace: true });
  }, [location.pathname, location.search, location.state, navigate, showTerminal]);

  // A19 (FR-01.63) — the Inbox terminal-fallback CTA navigates here via a deep
  // link (`?pane=terminal&focus=terminal`, built in lib/taskDeepLink.ts). It is
  // the same intent as the card-click nav-state above, but as a real URL so it
  // survives a reload / is shareable. Consume it through the SAME pendingFocus
  // path (no second attach path), then strip the query (replace:true) so an F5 /
  // back-forward does not re-snap focus. Ref-guarded against re-renders.
  const deepLinkFocusConsumedRef = useRef(false);
  useEffect(() => {
    const wanted = parseTerminalFocusIntent(location.search);
    if (!wanted) deepLinkFocusConsumedRef.current = false; // re-armed once the query is gone
    if (!wanted || deepLinkFocusConsumedRef.current) return;
    deepLinkFocusConsumedRef.current = true;
    showTerminal();
    setPendingFocus(true);
    navigate(location.pathname, { replace: true });
  }, [location.pathname, location.search, navigate, showTerminal]);

  // Ship's Log entry: `?pane=mission` shows Mission once, without saving it.
  useEffect(() => {
    if (!parseMissionIntent(location.search)) return;
    showLinkedMission();
    navigate(location.pathname, { replace: true });
  }, [location.pathname, location.search, navigate, showLinkedMission]);

  // Phase-3 review fix (HIGH) reverted (live-smoke 2026-05-05):
  // The explicit `useEffect(() => () => coord.cancelLaunch("page-unmount"), [])`
  // pattern was BROKEN by React 19 StrictMode dev mode, which fires
  // mount → cleanup → mount on every effect. The cleanup-fired
  // cancelLaunch immediately cancelled any pendingLaunch that another
  // effect (sessionStorage handover OR Launch CTA dispatch) had just
  // set, AND the second mount of the sessionStorage-read effect found
  // an empty entry (already consumed by the first mount) so it could
  // not recover. Result: auto-launch never fires in dev.
  //
  // The LaunchCoordinatorProvider's React state naturally GCs on
  // unmount, so an explicit cancel is not strictly required — the
  // provider's setState would have no observers to notify anyway. We
  // accept the deviation from AC-5 (deterministic cancel-reason
  // tracking on page-unmount) in favor of working dev-mode auto-launch.
  // The 30s pendingTimeoutMs inside the provider catches stale
  // launches if the page somehow ever holds a pending across an
  // unmount-without-real-unmount cycle.

  // Live-smoke fix (2026-05-05): pick up a pending-auto-launch handed
  // over from NewIssueModal via sessionStorage. The modal POSTs /launch
  // (server state transitions to awaiting_external_start) but stores
  // the commands in sessionStorage instead of writing to clipboard.
  // Dispatch them here so the EmbeddedTerminal injection effect picks
  // up the auto-execute. Idempotent — sessionStorage entry removed
  // after first read.
  // Unit 4: the view turning from chat to terminal on its own (the task was switched) must not dispatch a stored launch;
  // only a re-read this effect asked for below does (R-18: a stored launch is never dropped silently).
  const prevViewRef = useRef(taskView.view);
  useEffect(() => {
    const prevView = prevViewRef.current;
    prevViewRef.current = taskView.view;
    if (!taskId) return;
    if (typeof window === "undefined") return;
    if (taskView.view === "pending") return; // the entry survives until the terminal is there (FR-01.86, E-9)
    const key = `webui:pending-auto-launch:${taskId}`;
    if (taskView.view === "terminal" && prevView === "chat") {
      try { window.sessionStorage.removeItem(key); } catch { /* ignore */ }
      return;
    }
    let raw: string | null;
    try {
      raw = window.sessionStorage.getItem(key);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as {
        commands?: { powershell: string; cmd: string; posix: string };
        resume?: boolean;
        ts?: number;
      };
      // Drop entries older than 60s — defensive against stale entries
      // from a long-ago modal session.
      if (parsed.ts && Date.now() - parsed.ts > 60_000) {
        window.sessionStorage.removeItem(key);
        return;
      }
      if (parsed.commands && taskView.view === "chat") {
        // The page still shows the chat although the terminal was decided for this launch (a stale cached task): re-read the task first and
        // decide on the fresh task itself. A terminal task: dispatch once; still a chat: the reload notice, nothing typed into a chat.
        const { commands, resume } = parsed;
        void Promise.resolve(taskView.refreshTask?.()).catch(() => undefined).then((fresh) => {
          if (fresh === "terminal") coord.dispatchAutoLaunch(commands, resume === true);
          else taskView.requestReload();
        });
      } else if (parsed.commands) {
        coord.dispatchAutoLaunch(parsed.commands, parsed.resume === true);
      }
    } catch {
      // malformed entry — remove + skip
    } finally {
      try {
        window.sessionStorage.removeItem(key); // read once: the closure above carries the launch from here (at most one dispatch)
      } catch {
        // ignore
      }
    }
    // Run once on mount per taskId; the coord dispatch + EmbeddedTerminal
    // effect handles the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, taskView.view]);
  // Drives the readiness handshake: when the terminal reports ready=true
  // and a focus is pending, focus xterm. Single retry on next ready
  // transition keeps it simple — no busy loop. Reader-role tabs cancel
  // any pending launch so it cannot fire later.
  //
  // 2026-05-05 — Reader-cancel race fix: when a NEW WS attaches to an
  // EXISTING pty (StrictMode double-mount → first connection's cleanup
  // races with second connection's open; or genuine multi-tab handoff),
  // the server emits `ready{role:"reader"}` followed within ~5ms by
  // `writer-promoted` once the previous writer's close finalizes.
  // Cancelling immediately on the first reader-signal kills auto-launch
  // 50% of the time. Instead, defer the cancel by a stability window
  // (1500ms — typical promotion is <50ms; a real second-tab will stay
  // reader well beyond that). If `socket.role` flips to "writer" before
  // the timeout fires, the timeout is cleared — see effect below.
  const READER_CANCEL_STABILITY_MS = 1500;
  const readerCancelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleTerminalReady = useCallback(
    (ready: boolean, role: import("../hooks/useTerminalSocket").TerminalRole | null) => {
      if (ready && role === "reader" && coord.pendingLaunch) {
        if (readerCancelTimerRef.current === null) {
          readerCancelTimerRef.current = setTimeout(() => {
            readerCancelTimerRef.current = null;
            const handle = terminalRef.current;
            // Re-check role at firing time — promotion may have landed.
            if (handle?.role === "reader") {
              coord.cancelLaunch("role-not-writer");
            }
          }, READER_CANCEL_STABILITY_MS);
        }
      } else if (readerCancelTimerRef.current !== null) {
        // Role flipped away from reader (typically → writer); abort the cancel.
        clearTimeout(readerCancelTimerRef.current);
        readerCancelTimerRef.current = null;
      }
      if (!ready) return;
      if (!pendingFocus) return;
      const handle = terminalRef.current;
      if (!handle) return;
      handle.focus();
      setPendingFocus(false);
    },
    [pendingFocus, coord],
  );
  useEffect(() => {
    return () => {
      if (readerCancelTimerRef.current !== null) {
        clearTimeout(readerCancelTimerRef.current);
        readerCancelTimerRef.current = null;
      }
    };
    // Also on a task switch: task A's pending reader-cancel must not fire against task B's launch.
  }, [taskId]);

  // A21 (FR-01.65): `t` focuses the terminal + enters focus mode; Esc leaves.
  // Fence-guarded — inert while the terminal itself has focus (bytes reach the
  // pty). Focus mode is the EXISTING A18 maximize toggle (no parallel hide path).
  const focusTerminal = useCallback(() => {
    showTerminal();
    requestAnimationFrame(() => terminalRef.current?.focus());
  }, [showTerminal]);
  useTerminalFocusHotkey({ focusTerminal, enabled: !sw });
  const terminalActive = tabs.workspaceShown && (!phone || tabs.activePane === "center");
  const handleSelect = useCallback((path: string) => {
    setViewerRequest((prev) => ({ target: { path, outside: false }, nonce: (prev?.nonce ?? 0) + 1 }));
    setActivePane("right");
    if (phone) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-testid="viewer-back"]')?.focus({ preventScroll: true }));
    }
  }, [phone, setActivePane]);
  // FR-01.28: a file path clicked in the terminal opens in the shared Viewer (request effect switches the segment).
  const openFromTerminal = useCallback((target: ViewerTarget) => {
    setViewerRequest((prev) => ({ target, nonce: (prev?.nonce ?? 0) + 1 }));
    setActivePane("right");
  }, [setActivePane]);
  const terminalFileLinks = useTerminalFileOpen(task, openFromTerminal);
  if (error) {
    return (
      <div
        className="p-4 text-sm text-[var(--color-error,#DC2626)]"
        data-testid="task-detail-error"
      >
        Error loading task: {String(error)}
      </div>
    );
  }
  if (!task) {
    return (
      <div
        className="p-4 text-sm text-[var(--color-muted,#6b7280)]"
        data-testid="task-detail-loading"
      >
        Loading…
      </div>
    );
  }

  return (
    <ChatAppearanceProvider enabled={taskView.view === "chat"}>
    <TaskViewContext.Provider value={taskView}>
    <div
      className="flex h-full min-h-0 flex-col"
      data-testid="task-detail-page"
      data-layout={phone ? "phone" : undefined}
      style={{ background: "var(--color-bg, #f5f0eb)" }}
    >
      <h1 className="sr-only">{task.title}</h1><TaskDetailHeader task={task} modelName={transcript.modelName} />{(task as { swKept?: boolean }).swKept && <SwKeptLine className="px-4 pt-2" />}

      {/* Mission | Files & Terminal segmented switch + the glass "Open Ship's Log"
          button (A13, MissionTabRow). Files & Terminal stays the mount-default so
          the terminal / auto-launch / CI smoke gate stay byte-stable. */}
      {phone ? (
        <PhoneTaskTabs
          taskId={task.taskId}
          value={sw ? (tabs.infoOpen ? "info" : "mission") : tabs.phoneTab}
          onChange={sw ? (tab) => (tab === "info" ? tabs.openInfo() : showLinkedMission()) : tabs.selectPhoneTab}
          onHidden={tabs.fallBackToFiles}
          missionOnly={sw}
        />
      ) : (
        <MissionTabRow value={missionTab} onChange={sw ? showLinkedMission : setMissionTab} onHidden={tabs.fallBackToFiles} taskId={task.taskId} missionOnly={sw} />
      )}
      {/* Mission tab — the three equal-height glass cards (A13, MissionBody).
          With a mouse mounted only when selected. On a phone the same
          component also serves the Info tab. */}
      {mountMission ? (
        <MissionBody
          key={task.taskId}
          task={task}
          transcriptContent={transcript.content} transcriptTruncated={transcript.truncated}
          onOpenDocument={() => { if (!sw) setMissionTab("files"); }}
          phoneView={phone ? (tabs.infoOpen ? "info" : "mission") : undefined}
          onPhoneInfo={phone ? tabs.openInfo : undefined}
          shown={missionShown}
        />
      ) : null}
      {/* Files & Terminal — always mounted (hidden) so the terminal WS survives a
          tab flip. Inset to line up with the tab control + Mission body (2026-07-17). */}
      {!sw && <div className={!tabs.workspaceShown ? "hidden" : phone ? "min-h-0 flex-1" : "min-h-0 flex-1 px-0 pt-1 pb-0 md:px-4 md:pt-3 md:pb-4 lg:px-8 lg:pt-4 lg:pb-[22px]"}>
        <TaskDetailThreePane
          activePane={tabs.activePane}
          viewerRequestKey={viewerRequest?.nonce ?? 0}
          visible={tabs.workspaceShown}
          left={<FilesCard task={task} selectedPath={activePath} onSelect={handleSelect} />}
          center={
            <TaskCenterPane
              task={task}
              phone={phone}
              active={terminalActive}
              terminalRef={terminalRef}
              onReadyChange={handleTerminalReady}
              fileLinks={terminalFileLinks}
            />
          }
          right={
            <ViewCard
              task={task}
              compact={phone}
              visible={tabs.workspaceShown && (!phone || tabs.activePane === "right")}
              chatOnScreen={terminalActive && taskView.view === "chat"}
              segment={rightSegment}
              onSegmentChange={setRightSegment}
              request={viewerRequest}
              onActivePathChange={setActivePath}
              selectedPath={activePath}
              onSelect={handleSelect}
              onBack={() => setActivePane("left")}
            />
          }
        />
      </div>}
    </div>
    </TaskViewContext.Provider>
    </ChatAppearanceProvider>
  );
}
