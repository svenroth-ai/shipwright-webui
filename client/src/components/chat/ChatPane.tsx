/*
 * ChatPane — the chat of one task, in the place of the terminal (FR-01.86, AC-1..AC-10, E-4, E-5, E-8, E-10, E-11).
 *
 * It decides nothing about mounting (components/external/TaskCenterPane.tsx does): socket, feed and
 * dock (notices, the one pending permission, the message field). The message is sent when the
 * server says so: the draft is cleared only when the matching `user` item arrives; an error frame
 * or a lost connection while a send is in flight leaves the draft where it is and shows the reason.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import type { ChatClientFrame } from "../../types/chatWire";
import { ChatComposer } from "./ChatComposer";
import { ChatFeed } from "./ChatFeed";
import { ChatNotice } from "./ChatNotice";
import { ChatPermissionCard } from "./ChatPermissionCard";
import { pendingPermission } from "./chatGroups";
import { useImagePreviews } from "./chatImages";
import { endText, errorText } from "./chatRefusalText";
import { useChatDraft } from "./useChatDraft";
import { useChatSocket } from "./useChatSocket";

export interface ChatPaneProps {
  taskId: string;
  taskState: string;
  /** The pane is visible (another tab of the page may hide it). */
  active: boolean;
  /** The task-view setting changed while the page was open (E-10). */
  settingChanged: boolean;
  /** The engine refuses this task by design (codex, assistant): the page falls back to the terminal (E-11). */
  onUnsupported: () => void;
}

/** Another tab answering first is not an error for this one. */
const QUIET = new Set(["already_decided", "unknown_item"]);

async function stopTerminal(taskId: string): Promise<boolean> {
  try {
    return (await fetch(`/api/terminal/${encodeURIComponent(taskId)}/close`, { method: "POST" })).ok;
  } catch {
    return false;
  }
}

export function ChatPane({ taskId, taskState, active, settingChanged, onUnsupported }: ChatPaneProps) {
  const sock = useChatSocket(taskId);
  const { state } = sock;
  const previews = useImagePreviews();
  const draft = useChatDraft(taskId, previews);
  const [pending, setPending] = useState<{ text: string; users: number } | null>(null);
  const [problem, setProblem] = useState<{ text: string; stopTerminal?: boolean } | null>(null);
  const [endedNote, setEndedNote] = useState<string | null>(null);
  const handledError = useRef(0);

  const connected = sock.connection === "open";
  const closedTask = taskState === "done";
  const ready = connected && state.ready;
  const status = state.meta?.status ?? "idle";
  const items = state.items;
  const users = useMemo(() => items.filter((i) => i.kind === "user"), [items]);
  const permission = useMemo(() => pendingPermission(items), [items]);

  // The matching user item arrived: the server took the message, the draft goes (E-4).
  useEffect(() => {
    if (!pending) return;
    if (users.length > pending.users && users.slice(pending.users).some((u) => u.kind === "user" && u.text.trim() === pending.text)) {
      draft.clear();
      setPending(null);
    }
  }, [users, pending, draft]);

  // An error frame: shown in words, never kept as state of the conversation (E-3, E-4, E-11).
  useEffect(() => {
    const err = state.lastError;
    if (!err || err.nonce === handledError.current) return;
    handledError.current = err.nonce;
    if (err.code === "assistant_task" || err.code === "codex_task") { onUnsupported(); return; }
    if (QUIET.has(err.code)) return;
    setPending(null); // the send failed: the draft is still there
    setProblem({ text: errorText(err.code), stopTerminal: err.code === "terminal_session_running" });
  }, [state.lastError, onUnsupported]);

  // A lost connection while a send is in flight: the draft stays, the reason shows (E-4).
  useEffect(() => {
    if (connected || !pending) return;
    setPending(null);
    setProblem({ text: "The connection was lost before Claude confirmed the message. It is still in the field; send it again once the chat is back." });
  }, [connected, pending]);

  useEffect(() => {
    if (status === "ended") setEndedNote(endText(state.meta?.endedReason));
    else setEndedNote(null); // any other status: a fresh chat has begun (it may go starting -> idle between two renders)
  }, [status, state.meta?.endedReason]);

  const act = (frame: ChatClientFrame): void => {
    if (!ready || !sock.send(frame)) setProblem({ text: "Not connected to the chat. Wait a moment and try again." });
  };

  const send = (): void => {
    if (!ready || pending || closedTask) return;
    const text = draft.text.trim();
    const paths = draft.paths();
    if (text === "" && paths.length === 0) return;
    if (!sock.send({ type: "send", text, ...(paths.length > 0 ? { images: paths } : {}) })) {
      setProblem({ text: "Not connected to the chat. Wait a moment and try again." });
      return;
    }
    setProblem(null);
    setEndedNote(null);
    setPending({ text, users: users.length });
  };

  if (sock.connection === "refused" && sock.refusal) {
    return (
      <div className="chat-pane" data-testid="chat-pane">
        <div className="chat-refusal" data-testid="chat-refusal" role="alert">
          <h2 className="chat-refusal-title">Chat is not available</h2>
          <p>{sock.refusal.text}</p>
          <button type="button" className="chat-btn chat-btn-primary" onClick={sock.retry} data-testid="chat-retry">Try again</button>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-pane" data-testid="chat-pane" data-status={status}>
      <ChatFeed
        items={items}
        running={status === "running"}
        ready={ready}
        active={active}
        previews={previews}
        onAnswer={(id, answers) => act({ type: "answer", id, answers })}
        onPlan={(id, decision) => act({ type: "plan", id, decision })}
      />
      <div className="chat-dock" data-testid="chat-dock">
        {settingChanged && <ChatNotice level="warn" testId="chat-setting-changed">The task view setting changed. Reload the page to apply it.</ChatNotice>}
        {!connected && <ChatNotice level="warn" testId="chat-disconnected">Connection lost. Trying to reconnect. Messages cannot be sent until the chat is back.</ChatNotice>}
        {closedTask && <ChatNotice testId="chat-task-done">{errorText("task_done")}</ChatNotice>}
        {endedNote && <ChatNotice testId="chat-ended" onDismiss={() => setEndedNote(null)}>{endedNote}</ChatNotice>}
        {problem && (
          <ChatNotice
            level="error"
            testId="chat-problem"
            onDismiss={() => setProblem(null)}
            action={problem.stopTerminal ? { label: "Stop terminal session", testId: "chat-stop-terminal", onClick: () => void stopTerminal(taskId).then((ok) => setProblem(ok ? null : { text: "The terminal session could not be stopped. Use the menu at the top right of the task." })) } : undefined}
          >
            {problem.text}
          </ChatNotice>
        )}
        {permission && <ChatPermissionCard item={permission} ready={ready} onDecide={(id, decision, remember) => act({ type: "permission", id, decision, ...(remember ? { remember: true } : {}) })} />}
        <ChatComposer
          draft={draft}
          meta={state.meta}
          ready={ready && !closedTask}
          sending={pending !== null}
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
