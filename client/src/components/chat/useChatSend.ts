/*
 * useChatSend — what the pane knows about sending (FR-01.86, E-4, E-11): the send in flight, the one whose
 * acknowledgement was lost, the problem line, the end note and the actions. Split out of ChatPane.tsx.
 * The draft is cleared only when the matching `user` item arrives.
 */
import { useEffect, useRef, useState } from "react";

import { CHAT_INBOUND_FRAME_BYTES, type ChatClientFrame } from "../../types/chatWire";
import { endText, errorText, errorTextWith } from "../../lib/chatRefusalText";
import type { useChatDraft, DraftSnapshot } from "./useChatDraft";
import type { ChatSocket } from "./useChatSocket";

/** Another tab answering first is not an error for this one. */
const QUIET = new Set(["already_decided", "unknown_item"]);

/** Errors that can only come from a failed send PARSE: the server could not read the id, so they carry none. */
const SEND_PARSE_ERRORS = new Set(["frame_too_large", "invalid_frame"]);

export const LOST_TEXT = "The connection was lost before Claude confirmed the message. It is still in the field; send it again once the chat is back.";
const AFTER_TERMINAL_TEXT = "The terminal session of this task just ended. The chat can continue in a few seconds; your message is still in the field.";
export const WAIT_TEXT = "Claude may still be receiving your message. Wait a moment before sending it again.";

/** Letters, digits and hyphen only, unique per send (the server echoes it on the user item). */
function newClientId(): string {
  const rnd = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `c-${rnd}`.slice(0, 64);
}

export async function stopTerminal(taskId: string): Promise<boolean> {
  try {
    return (await fetch(`/api/terminal/${encodeURIComponent(taskId)}/close`, { method: "POST" })).ok;
  } catch {
    return false;
  }
}

export interface ChatProblem { text: string; stopTerminal?: boolean; openTerminal?: boolean; lost?: boolean }

interface Args {
  taskState: string;
  sock: ChatSocket;
  draft: ReturnType<typeof useChatDraft>;
  onUnsupported: () => void;
  onTaskViewStale?: () => void;
  afterTerminal?: boolean;
}

export function useChatSend({ taskState, sock, draft, onUnsupported, onTaskViewStale, afterTerminal }: Args) {
  const [pending, setPending] = useState<{ clientId: string; submitted: DraftSnapshot } | null>(null);
  // A send whose acknowledgement was lost with the connection: the server may still deliver it, so its id is kept (C-1).
  const [unconfirmed, setUnconfirmed] = useState<{ clientId: string; submitted: DraftSnapshot } | null>(null);
  const [problem, setProblem] = useState<ChatProblem | null>(null);
  const everConnected = useRef(false);
  const [endedNote, setEndedNote] = useState<string | null>(null);
  const handledError = useRef(0);

  const { state } = sock;
  const connected = sock.connection === "open";
  if (connected) everConnected.current = true;
  const closedTask = taskState === "done";
  const ready = connected && state.ready;
  const status = state.meta?.status ?? "idle";
  const items = state.items;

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

  return { connected, everConnected, closedTask, ready, status, pending, holdUnconfirmed, problem, setProblem, endedNote, setEndedNote, act, send };
}
