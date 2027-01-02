import { CenteredChatLoading } from "../common/ChatLoading";
/*
 * TaskCenterPane — the centre card of the task page (FR-01.86, AC-1, E-9, E-10).
 *
 * The terminal block lives here unchanged; when the page decided the task is shown as a chat
 * (hooks/useTaskView.ts) the lazy ChatPane takes its place. While the setting loads neither
 * mounts. This is the ONE file outside components/chat/ that may import from it
 * (client/src/test/chat-folder-import-fence.test.ts).
 *
 * The chat is created ONCE, here, and portalled into the one container of chatSlot.tsx; the container
 * sits in this card's (empty) home box or, while the Mission tab shows it, in the Mission middle.
 */
import { Suspense, lazy, useCallback, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";

import { useTaskViewContext } from "../../contexts/TaskViewContext";
import { ChatAppearanceContext, useSharedChatAppearance } from "../../hooks/useChatAppearance";
import type { ExternalTask } from "../../lib/externalApi";
import { emptyChatHint, SW_DRAFT_HINT } from "../../lib/taskViewMode";
import { useIsSwDraft } from "../../hooks/useSwDraft";
import { useOpenSwChat } from "../../hooks/useSwChatOpened";
import { fetchSwChatFrame, swChatKey } from "../../lib/swChatApi";
import { useQuery } from "@tanstack/react-query";
import { useSettings } from "../../hooks/useSettings";
import { useActiveChatPlace, useChatSlotContainer, useChatSlotPlace, useLiveChatPlace } from "./chatSlot";
import { useTerminalNotices } from "./TerminalNotices";
import { FocusModeToggle } from "./FocusModeToggle";
import { ViewerToggle } from "./ViewerToggle";
import { PrivacyDisclosureFooter } from "./TerminalPrivacyFooter";
import { TerminalDictation } from "../terminal/TerminalDictation";
import type { EmbeddedTerminalHandle } from "../terminal/EmbeddedTerminal";

// Lazy-load the xterm bundle so the ~120 KB gz only ships when a TaskDetail
// actually opens a terminal (external review F6); the chat bundle likewise.
const EmbeddedTerminal = lazy(() => import("../terminal/EmbeddedTerminal").then((m) => ({ default: m.EmbeddedTerminal })));
const ChatPane = lazy(() => import("../chat/ChatPane").then((m) => ({ default: m.ChatPane })));

type TerminalProps = ComponentProps<typeof EmbeddedTerminal>;

interface Props {
  task: ExternalTask;
  phone: boolean;
  active: boolean;
  terminalRef: Ref<EmbeddedTerminalHandle>;
  onReadyChange: TerminalProps["onReadyChange"];
  fileLinks: TerminalProps["fileLinks"];
}

/**
 * The chat frame of a Shipwright 2.0 change: no terminal and no "Chat" tab stand beside it, so it sits where the Mission tab
 * shows a chat, on every layout. The page decides no view for such a change. With the task view setting on terminal, a
 * sentence and "Open as chat" stand above the feed, where the chat would have a message field; the button opens this
 * change's chat until the page is left.
 */
export function SwChatPlace({ task, shown, fallback }: { task: ExternalTask; shown: boolean; fallback: ReactNode }) {
  const settings = useSettings().data;
  const [opened, open] = useOpenSwChat(task.taskId);
  const asChat = settings?.taskView === "chat" || opened;
  const appearance = useSharedChatAppearance(asChat);
  // The chat frame says whether the chat of this change has a message field (`live`). Nothing is offered before it does.
  const frame = useQuery({
    queryKey: swChatKey(task.taskId),
    queryFn: () => fetchSwChatFrame(task.taskId),
    enabled: shown && Boolean(settings) && !asChat,
    refetchInterval: (query) => (query.state.data?.pending ? 1_000 : 3_000),
  });
  // A frame with nothing in it (the change is being read again) keeps the last answer, as in the chat.
  const live = useRef(false);
  if (frame.data?.items.length || frame.data?.live) live.current = Boolean(frame.data.live);
  if (!asChat && (!settings || !live.current)) return <>{fallback}</>;
  if (!asChat) {
    return (
      <div className="mc-chat-offer" data-testid="sw-chat-offer">
        <div className="glass-card mc-chat-offer-bar">
          <p>This change is talked to in the chat.</p>
          <button type="button" className="btn-primary" onClick={open} data-testid="sw-open-chat">Open as chat</button>
        </div>
        {fallback}
      </div>
    );
  }
  return (
    <section className="ft-card ft-term mc-chat-place" data-testid="mission-chat-place" data-chat-appearance={appearance}>
      <div className="relative min-h-0 flex-1" data-testid="mission-chat-box">
        <Suspense fallback={<CenteredChatLoading text="Loading chat…" />}>
          <ChatPane taskId={task.taskId} taskState={task.state} active={shown} onUnsupported={() => undefined} />
        </Suspense>
      </div>
    </section>
  );
}

export function TaskCenterPane({ task, phone, active, terminalRef, onReadyChange, fileLinks }: Props) {
  const { view, settingChanged, showWorkspace, nothingSent, switchView, refreshTask, justLeftTerminal } = useTaskViewContext();
  const appearance = useSharedChatAppearance(view === "chat"); // the page's one resolution, shared with the Mission place (FR-01.86, E-2, E-3)
  const container = useChatSlotContainer(view === "chat");
  const homeRef = useChatSlotPlace("home", true);
  const place = useActiveChatPlace();
  const livePlace = useLiveChatPlace();
  const placeRef = useRef(place);
  placeRef.current = place;
  // "Open in terminal" (unit 4, R-12) and the chat's own "this task cannot run as a chat" (R-10) both go through the route: there is no
  // client-only fallback (R-16b). On a refusal the chat stays and the problem line under the View row says why; from the Mission tab a
  // successful switch lands the user on the terminal.
  const openInTerminal = useCallback(() => {
    const fromMission = placeRef.current === "mission";
    const done = switchView ? switchView("terminal") : Promise.resolve(false);
    void done.then((ok) => {
      if (ok && fromMission) showWorkspace();
    });
  }, [switchView, showWorkspace]);
  const swDraft = useIsSwDraft(task);
  const notice = settingChanged && (
    <div className="chat-view-notice shrink-0 border-b border-[var(--line)] bg-[var(--inset)] px-3 py-2 text-[12px] text-[var(--ink)]" role="status" data-testid="task-view-reload-notice">
      The task view setting changed. Reload the page to apply it.
    </div>
  );
  const chatColumn = (
    <ChatAppearanceContext.Provider value={appearance}>
    <div className="flex h-full min-h-0 flex-col">
      {notice}
      <div id="task-center-panel-chat" className="relative min-h-0 flex-1" data-testid="task-detail-chat">
        <Suspense fallback={<CenteredChatLoading text="Loading chat…" />}>
          <ChatPane taskId={task.taskId} taskState={task.state} active={place === "mission" ? true : active} place={place} livePlace={livePlace} onUnsupported={openInTerminal} onOpenInTerminal={openInTerminal} onTaskViewStale={refreshTask} afterTerminal={justLeftTerminal} emptyHint={swDraft ? SW_DRAFT_HINT : emptyChatHint(task, nothingSent)} />
        </Suspense>
      </div>
    </div>
    </ChatAppearanceContext.Provider>
  );
  const notices = useTerminalNotices(task.taskId);
  const [terminalMeta, setTerminalMeta] = useState<{ replayOnly: boolean | null; scrollbackBytes: number | null; retentionDays: number | null; scrollbackDir: string | null }>({
    replayOnly: null, scrollbackBytes: null, retentionDays: null, scrollbackDir: null,
  });
  return (
    <section className="ft-card ft-term flex h-full min-h-0 flex-col" data-testid="task-detail-center" data-chat-appearance={view === "chat" ? appearance : undefined}>
      {/* The greyed .ft-head band stays for FocusModeToggle; role="tab" is deliberately NOT kept as a decorative one-item tablist. */}
      {!phone && (
        <div className="ft-head text-[12px]" data-testid="task-detail-center-header">
          <span className="ft-title">{view === "chat" ? "Chat" : "Terminal"}</span>
          <ViewerToggle /><FocusModeToggle />
        </div>
      )}
      {view !== "chat" && notice}
      {view === "chat" ? (
        <div ref={homeRef} className="relative min-h-0 flex-1" data-testid="task-detail-chat-home">
          {container ? null : chatColumn}
        </div>
      ) : view === "terminal" ? (
        <div id="task-center-panel-terminal" className="relative min-h-0 flex-1" data-testid="task-detail-terminal">
          <Suspense fallback={<div className="p-4 text-xs text-[var(--color-muted,#6b7280)]">Loading terminal…</div>}>
            <EmbeddedTerminal
              key={task.view ?? "setting"} // a later return mounts a fresh socket (R-16c)
              ref={terminalRef}
              taskId={task.taskId}
              taskState={task.state}
              active={active}
              layoutRevision={phone ? "compact" : "desktop"}
              onReadyChange={onReadyChange}
              onGitignoreSuggestion={notices.onGitignoreSuggestion}
              onPasteImageError={notices.onPasteImageError}
              onTerminalMeta={setTerminalMeta}
              fileLinks={fileLinks}
            />
          </Suspense>
          {task.runtime === "codex" && !task.claimToken && <TerminalDictation key={task.taskId} active={active} />}
          {notices.notices}
          {/* ADR-068-A1 AC-15 + iterate v0.8.2 AC-8/AC-9: privacy disclosure (compact, dismissible). */}
          <PrivacyDisclosureFooter
            scrollbackBytes={terminalMeta.scrollbackBytes}
            retentionDays={terminalMeta.retentionDays}
            scrollbackDir={terminalMeta.scrollbackDir}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1" data-testid="task-detail-center-pending" aria-busy="true" />
      )}
      {view === "chat" && container && createPortal(chatColumn, container)}
    </section>
  );
}
