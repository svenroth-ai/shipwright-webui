/*
 * ChatPane — the chat of one task, in the place of the terminal (FR-01.86, AC-1..AC-10, E-4, E-5, E-8, E-11).
 *
 * It decides nothing about mounting (components/external/TaskCenterPane.tsx does): socket, feed and
 * dock (notices, the one pending permission, the message field). The message is sent when the
 * server says so: the draft is cleared only when the matching `user` item arrives; an error frame
 * or a lost connection while a send is in flight leaves the draft where it is and shows the reason.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { CHAT_INBOUND_FRAME_BYTES, type ChatClientFrame } from "../../types/chatWire";
import { ChatMarkdownContext } from "../external/MarkdownText";
import { ChatComposer } from "./ChatComposer";
import { ChatFeed } from "./ChatFeed";
import { ChatNotice } from "./ChatNotice";
import { ChatPermissionCard } from "./ChatPermissionCard";
import { pendingPermission } from "./chatGroups";
import { useImagePreviews } from "./chatImages";
import { ChatAppearanceContext, useSharedChatAppearance } from "../../hooks/useChatAppearance";
import { endText, errorText, errorTextWith } from "../../lib/chatRefusalText";
import { useChatDraft, type DraftSnapshot } from "./useChatDraft";
import { useChatSocket } from "./useChatSocket";

export interface ChatPaneProps {
  taskId: string;
  taskState: string;
  /** The pane is visible (another tab of the page may hide it). */
  active: boolean;
  /** Where the pane is shown now ("home" or "mission"); a change makes the feed restore its reading position. */
  place?: string;
  /** The place the pane is in right now; a render can lag one commit behind a move (see ChatFeed). */
  livePlace?: () => string;
  /** The engine refuses this task by design (codex, assistant): the page falls back to the terminal (E-11). */
  onUnsupported: () => void;
  /** What the empty conversation says (E-16); the mount file knows whether a start command is waiting. */
  emptyHint?: string;
  /** Shows this task with the terminal, where Claude asks its own trust question (E-21). */
  onOpenInTerminal?: () => void;
  /** The stored view of the task changed behind this tab (unit 4, R-8): re-read the task so the page follows it. */
  onTaskViewStale?: () => void;
  /** The task was just switched from the terminal (R-1): the "may be live elsewhere" refusal then says why. */
  afterTerminal?: boolean;
}

/** Another tab answering first is not an error for this one. */
const QUIET = new Set(["already_decided", "unknown_item"]);

/** Errors that can only come from a failed send PARSE: the server could not read the id, so they carry none. */
const SEND_PARSE_ERRORS = new Set(["frame_too_large", "invalid_frame"]);

const LOST_TEXT = "The connection was lost before Claude confirmed the message. It is still in the field; send it again once the chat is back.";
const AFTER_TERMINAL_TEXT = "The terminal session of this task just ended. The chat can continue in a few seconds; your message is still in the field.";
const WAIT_TEXT = "Claude may still be receiving your message. Wait a moment before sending it again.";

/** Letters, digits and hyphen only, unique per send (the server echoes it on the user item). */
function newClientId(): string {
  const rnd = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `c-${rnd}`.slice(0, 64);
}

async function stopTerminal(taskId: string): Promise<boolean> {
  try {
    return (await fetch(`/api/terminal/${encodeURIComponent(taskId)}/close`, { method: "POST" })).ok;
  } catch {
    return false;
  }
}

/**
 * The chat Markdown context is provided ONCE here (R-1): everything Claude wrote that renders as Markdown below this
 * point (replies, plans) gets the chat treatment (remote images become links, code blocks get the copy button), so
 * no chat child can forget it. Permission texts, question texts and notices are plain text and never reach Markdown.
 */
export function ChatPane(props: ChatPaneProps) {
  return (
    <ChatMarkdownContext.Provider value={true}>
      <ChatPaneBody {...props} />
    </ChatMarkdownContext.Provider>
  );
}

/** The appearance of this chat: the page's one resolution when it provides it, otherwise its own (E-2, E-3). */
function ChatPaneBody(props: ChatPaneProps) {
  const appearance = useSharedChatAppearance();
  return (
    <ChatAppearanceContext.Provider value={appearance}>
      <ChatPaneInner {...props} appearance={appearance} />
    </ChatAppearanceContext.Provider>
  );
}

function ChatPaneInner({ taskId, taskState, active, place, livePlace, onUnsupported, emptyHint, onOpenInTerminal, onTaskViewStale, afterTerminal, appearance }: ChatPaneProps & { appearance: string }) {
  const sock = useChatSocket(taskId);
  const { state } = sock;
  const previews = useImagePreviews(taskId);
  const draft = useChatDraft(taskId, previews);
  const [pending, setPending] = useState<{ clientId: string; submitted: DraftSnapshot } | null>(null);
  // A send whose acknowledgement was lost with the connection: the server may still deliver it, so its id is kept (C-1).
  const [unconfirmed, setUnconfirmed] = useState<{ clientId: string; submitted: DraftSnapshot } | null>(null);
  const [problem, setProblem] = useState<{ text: string; stopTerminal?: boolean; openTerminal?: boolean; lost?: boolean } | null>(null);
  const everConnected = useRef(false);
  const [endedNote, setEndedNote] = useState<string | null>(null);
  const handledError = useRef(0);

  const connected = sock.connection === "open";
  if (connected) everConnected.current = true;
  const closedTask = taskState === "done";
  const ready = connected && state.ready;
  const status = state.meta?.status ?? "idle";
  const items = state.items;
  const permission = useMemo(() => pendingPermission(items), [items]);

  // The user item carrying THIS send's id arrived: the server took the message, what was submitted leaves the draft (E-4).
  // Another socket sending the same text has another id and acknowledges nothing here.
  useEffect(() => {
    if (!pending) return;
    if (items.some((i) => i.kind === "user" && i.clientId === pending.clientId)) {
      draft.consume(pending.submitted);
      setPending(null);
    }
  }, [items, pending, draft]);

  // A later snapshot or item carries the id of an unconfirmed send: the message did arrive, so the draft goes and the warning with it.
  useEffect(() => {
    if (!unconfirmed || !items.some((i) => i.kind === "user" && i.clientId === unconfirmed.clientId)) return;
    draft.consume(unconfirmed.submitted);
    setUnconfirmed(null);
    setProblem((p) => (p?.lost ? null : p));
  }, [items, unconfirmed, draft]);

  // An error frame: shown in words, never kept as state of the conversation (E-3, E-4, E-11).
  useEffect(() => {
    const err = state.lastError;
    if (!err || err.nonce === handledError.current) return;
    handledError.current = err.nonce;
    if (err.code === "assistant_task" || err.code === "codex_task") { onUnsupported(); return; }
    if (err.code === "task_view_terminal") { onTaskViewStale?.(); return; } // the task was switched to the terminal: the page follows the stored view
    if (QUIET.has(err.code)) return;
    // Only the refusal of THIS send ends it; an error from a card action or another tab's send leaves it pending (C-1).
    if (err.clientId !== undefined && err.clientId === pending?.clientId) setPending(null); // the send failed: the draft is still there
    if (err.clientId === undefined && SEND_PARSE_ERRORS.has(err.code) && pending) { // refused before the id could be read (D-2): the id is kept, a late acceptance is still reconciled (F-2)
      setUnconfirmed(pending);
      setPending(null);
    }
    if (err.clientId !== undefined && err.clientId === unconfirmed?.clientId) setUnconfirmed(null);
    setProblem({ text: err.code === "session_maybe_live_elsewhere" && afterTerminal ? AFTER_TERMINAL_TEXT : errorTextWith(err.code, err.message), stopTerminal: err.code === "terminal_session_running", openTerminal: err.code === "folder_not_trusted" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per error frame (nonce); pending / unconfirmed are read as they are then
  }, [state.lastError, onUnsupported]);

  // A lost connection while a send is in flight: the draft stays, the reason shows (E-4).
  useEffect(() => {
    if (connected || !pending) return;
    setUnconfirmed(pending);
    setPending(null);
    setProblem({ lost: true, text: LOST_TEXT });
  }, [connected, pending]);

  // The stored view says terminal: at connect (a refused upgrade) or because this chat was ended for the switch (R-8).
  const refusalCode = sock.refusal?.code;
  const endedReason = state.meta?.endedReason;
  useEffect(() => {
    if (refusalCode === "task_view_terminal" || (status === "ended" && endedReason === "view_switched")) onTaskViewStale?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per change of the refusal or of the end reason
  }, [refusalCode, status, endedReason]);

  useEffect(() => {
    if (status === "ended") setEndedNote(endText(state.meta?.endedReason));
    else setEndedNote(null); // any other status: a fresh chat has begun (it may go starting -> idle between two renders)
  }, [status, state.meta?.endedReason]);

  const act = (frame: ChatClientFrame): void => {
    if (!ready || !sock.send(frame)) setProblem({ text: "Not connected to the chat. Wait a moment and try again." });
  };

  // The draft is exactly what an unconfirmed send submitted: sending it again reuses that send's id, so the server can drop a duplicate (D-1).
  const sentKeys = draft.attachments.filter((a) => a.path !== null).map((a) => a.key).join();
  const unchanged = unconfirmed !== null && draft.text === unconfirmed.submitted.text && sentKeys === unconfirmed.submitted.keys.join();
  // The server may still be receiving the unconfirmed message while a chat starts or a turn runs: wait instead of inviting a duplicate.
  const holdUnconfirmed = unchanged && (status === "starting" || status === "running");

  const send = (): void => {
    if (!ready || pending || closedTask || holdUnconfirmed) return;
    const text = draft.text.trim();
    const paths = draft.paths();
    if (text === "" && paths.length === 0) return;
    const clientId = unchanged && unconfirmed ? unconfirmed.clientId : newClientId();
    const frame: ChatClientFrame = { type: "send", text, clientId, ...(paths.length > 0 ? { images: paths } : {}) };
    if (new TextEncoder().encode(JSON.stringify(frame)).length > CHAT_INBOUND_FRAME_BYTES) { // the server would refuse it unread: say so here, send nothing (D-2)
      setProblem({ text: errorText("frame_too_large") });
      return;
    }
    if (!sock.send(frame)) {
      setProblem({ text: "Not connected to the chat. Wait a moment and try again." });
      return;
    }
    setProblem(null);
    setUnconfirmed(null);
    setEndedNote(null);
    setPending({ clientId, submitted: draft.snapshot() });
  };

  if (sock.connection === "refused" && sock.refusal) {
    return (
      <div className="chat-pane" data-testid="chat-pane" data-chat-appearance={appearance}>
        <div className="chat-refusal" data-testid="chat-refusal" role="alert">
          <h2 className="chat-refusal-title">Chat is not available</h2>
          <p>{sock.refusal.text}</p>
          <button type="button" className="chat-btn chat-btn-primary" onClick={sock.retry} data-testid="chat-retry">Try again</button>
          {sock.refusal.code === "folder_not_trusted" && onOpenInTerminal && (
            <button type="button" className="chat-btn" onClick={onOpenInTerminal} data-testid="chat-open-terminal">Open in terminal</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chat-pane" data-testid="chat-pane" data-status={status} data-chat-appearance={appearance}>
      <ChatFeed
        items={items}
        running={status === "running"}
        ready={ready}
        active={active}
        place={place}
        livePlace={livePlace}
        emptyHint={emptyHint}
        previews={previews}
        activity={state.meta?.activity}
        compacting={state.meta?.compacting}
        turnStartedAt={state.meta?.turnStartedAt}
        clockSkew={state.clockSkew}
        background={state.meta?.background}
        onAnswer={(id, answers) => act({ type: "answer", id, answers })}
        onPlan={(id, decision) => act({ type: "plan", id, decision })}
      />
      <div className="chat-dock" data-testid="chat-dock">
        {!connected && everConnected.current && <ChatNotice level="warn" testId="chat-disconnected">Connection lost. Trying to reconnect. Messages cannot be sent until the chat is back.</ChatNotice>}
        {!connected && !everConnected.current && <ChatNotice testId="chat-connecting">Connecting...</ChatNotice>}
        {closedTask && <ChatNotice testId="chat-task-done">{errorText("task_done")}</ChatNotice>}
        {endedNote && <ChatNotice testId="chat-ended" onDismiss={() => setEndedNote(null)}>{endedNote}</ChatNotice>}
        {problem && (
          <ChatNotice
            level="error"
            testId="chat-problem"
            onDismiss={() => setProblem(null)}
            action={problem.openTerminal && onOpenInTerminal ? { label: "Open in terminal", testId: "chat-open-terminal-problem", onClick: onOpenInTerminal } : problem.stopTerminal ? { label: "Stop terminal session", testId: "chat-stop-terminal", onClick: () => void stopTerminal(taskId).then((ok) => setProblem(ok ? null : { text: "The terminal session could not be stopped. Use the menu at the top right of the task." })) } : undefined}
          >
            {problem.lost ? (holdUnconfirmed ? WAIT_TEXT : LOST_TEXT) : problem.text}
          </ChatNotice>
        )}
        {permission && <ChatPermissionCard item={permission} ready={ready} onDecide={(id, decision, remember) => act({ type: "permission", id, decision, ...(remember ? { remember: true } : {}) })} />}
        <ChatComposer
          draft={draft}
          meta={state.meta}
          commands={state.commands}
          ready={ready && !closedTask}
          sending={pending !== null || holdUnconfirmed}
          onSend={send}
          onStop={() => act({ type: "stop" })}
          onCancelStart={() => act({ type: "end" })}
          onModel={(model) => act({ type: "set_model", model })}
          onMode={(mode) => act({ type: "set_mode", mode })}
        />
      </div>
    </div>
  );
}
