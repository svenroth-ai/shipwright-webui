/*
 * useChatSend — what the pane knows about sending (FR-01.86, E-4, E-11): the send in flight, the one whose
 * acknowledgement was lost, the problem line, the end note and the actions. Split out of ChatPane.tsx.
 * The draft is cleared only when the matching `user` item arrives. A send pressed while the chat is not ready
 * waits (useArmedSend.ts) and goes out once, with what the field then holds.
 */
import { assistantChatId } from "../../lib/assistantChatApi";
import { useEffect, useRef, useState } from "react";

import { CHAT_INBOUND_FRAME_BYTES, type ChatClientFrame, type AssistantOptions } from "../../types/chatWire";
import { endText, errorText, errorTextWith } from "../../lib/chatRefusalText";
import { CLOSING_END_REASONS, NOT_SENT_CONNECTED_TEXT, NOT_SENT_TEXT, useArmedSend } from "./useArmedSend";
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
  taskId: string;
  taskState: string;
  sock: ChatSocket;
  draft: ReturnType<typeof useChatDraft>;
  onUnsupported: () => void;
  onTaskViewStale?: () => void;
  afterTerminal?: boolean;
  creator?: boolean;
  managed?: boolean;
  assistantOptions?: AssistantOptions;
  onManagedRefusal?: () => void;
  onCreatorSent?: () => void;
  onCreatorSubmitted?: (text: string, clientId: string, assistantOptions?:AssistantOptions,images?:string[]) => void;
  creatorRecovery?: { text: string; clientId: string; assistantOptions?:AssistantOptions;images?:string[] };
}

interface Submission { clientId:string; submitted:DraftSnapshot; assistantOptions?:AssistantOptions; retry?:boolean }

export function useChatSend({ taskId, taskState, sock, draft, onUnsupported, onTaskViewStale, afterTerminal, creator, managed, assistantOptions, onManagedRefusal, onCreatorSent, onCreatorSubmitted, creatorRecovery }: Args) {
  const [pending, setPending] = useState<Submission | null>(null);
  // A send whose acknowledgement was lost with the connection: the server may still deliver it, so its id is kept (C-1).
  const [unconfirmed, setUnconfirmed] = useState<Submission | null>(() =>
    creatorRecovery ? { clientId: creatorRecovery.clientId, submitted: { text: creatorRecovery.text, keys: creatorRecovery.images ?? [] }, assistantOptions:creatorRecovery.assistantOptions } : null);
  const [problem, setProblem] = useState<ChatProblem | null>(() => creatorRecovery ? { lost: true, text: LOST_TEXT } : null);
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
  const endedReason = state.meta?.endedReason;
  // Ready for a send: the socket is open, its snapshot is in, and it is not about to be closed by the server (S-c).
  const closing = status === "ended" && endedReason !== undefined && CLOSING_END_REASONS.has(endedReason);
  const sendable = ready && !closing;
  const armed = useArmedSend(() => setProblem({ text: connected ? NOT_SENT_CONNECTED_TEXT : NOT_SENT_TEXT }));
  const rearmed = useRef<string | null>(null);

  // The user item carrying THIS send's id arrived: the server took the message, what was submitted leaves the draft (E-4).
  // Another socket sending the same text has another id and acknowledges nothing here.
  useEffect(() => {
    if (!pending) return;
    if (items.some((i) => i.kind === "user" && i.clientId === pending.clientId)) {
      draft.consume(pending.submitted);
      onCreatorSent?.();
      setPending(null);
    }
  }, [items, pending, draft]);

  // A later snapshot or item carries the id of an unconfirmed send: the message did arrive, so the draft goes and the warning with it.
  useEffect(() => {
    if (!unconfirmed || !items.some((i) => i.kind === "user" && i.clientId === unconfirmed.clientId)) return;
    draft.consume(unconfirmed.submitted);
    onCreatorSent?.();
    setUnconfirmed(null);
    setProblem((p) => (managed || p?.lost ? null : p));
  }, [items, unconfirmed, draft]);

  // An error frame: shown in words, never kept as state of the conversation (E-3, E-4, E-11).
  useEffect(() => {
    const err = state.lastError;
    if (!err || err.nonce === handledError.current) return;
    handledError.current = err.nonce;
    if (err.code === "assistant_task" || err.code === "codex_task") { onUnsupported(); return; }
    if (err.code === "task_view_terminal") { onTaskViewStale?.(); return; } // the task was switched to the terminal: the page follows the stored view
    if (QUIET.has(err.code)) return;
    // Refused because the chat had ended and this socket is going away: not accepted, so the same send waits for the next one, once (S-e).
    const lost = [pending, unconfirmed].find((s) => s !== null && s.clientId === err.clientId);
    if (!creator && err.code === "session_ended" && (!connected || closing) && lost && rearmed.current !== lost.clientId) {
      rearmed.current = lost.clientId;
      armed.arm({ taskId, clientId: lost.clientId, submitted: lost.submitted });
      setPending(null);
      setUnconfirmed(null);
      setProblem(null);
      return;
    }
    // A refused retry does not resolve the original send. A matching user item
    // or the runtime's definitive choice refusal takes precedence.
    if (managed && lost && items.some(i=>i.kind==="user" && i.clientId===lost.clientId)) return;
    if (managed && lost && err.code !== "assistant_options_refused" && err.code !== "session_ended" &&
        (lost.retry || lost===unconfirmed)) {
      setUnconfirmed(lost);
      setPending(null);
      setProblem({ text:errorTextWith(err.code,err.message,state.meta?.client) });
      return;
    }
    if (managed && lost && err.code === "session_ended") {
      setUnconfirmed(lost); setPending(null); setProblem({lost:true,text:LOST_TEXT}); return;
    }
    // Only the refusal of THIS send ends it; an error from a card action or another tab's send leaves it pending (C-1).
    if (err.clientId !== undefined && err.clientId === pending?.clientId) setPending(null); // the send failed: the draft is still there
    if (err.clientId === undefined && SEND_PARSE_ERRORS.has(err.code) && pending) { // refused before the id could be read (D-2): the id is kept, a late acceptance is still reconciled (F-2)
      setUnconfirmed(pending);
      setPending(null);
    }
    if (err.clientId !== undefined && err.clientId === unconfirmed?.clientId) setUnconfirmed(null);
    if (managed && lost && err.code === "assistant_options_refused" && err.clientId === lost.clientId) { onCreatorSent?.(); onManagedRefusal?.(); }
    setProblem({ text: err.code === "session_maybe_live_elsewhere" && afterTerminal ? AFTER_TERMINAL_TEXT : errorTextWith(err.code, err.message, state.meta?.client), stopTerminal: err.code === "terminal_session_running", openTerminal: err.code === "folder_not_trusted" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per error frame (nonce); pending / unconfirmed are read as they are then
  }, [state.lastError, onUnsupported]);

  // A lost connection while a send is in flight: the draft stays, the reason shows (E-4).
  useEffect(() => {
    if (connected || !pending) return;
    if (armed.intent.current?.clientId === pending.clientId) { setPending(null); return; } // refused and waiting again, not lost
    setUnconfirmed(pending);
    setPending(null);
    setProblem({ lost: true, text: LOST_TEXT });
  }, [connected, pending]);

  // The stored view says terminal: at connect (a refused upgrade) or because this chat was ended for the switch (R-8).
  const refusalCode = sock.refusal?.code;
  useEffect(() => {
    if (refusalCode === "task_view_terminal" || (status === "ended" && endedReason === "view_switched")) onTaskViewStale?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per change of the refusal or of the end reason
  }, [refusalCode, status, endedReason]);

  // The server says "shutting down" while it still runs. "Restarted" is true only once a server answers again.
  const shutDown = useRef<string | null>(null);
  useEffect(() => {
    if (status === "ended" && endedReason === "server_shutdown") {
      shutDown.current = taskId;
      setEndedNote(null);
    } else if (status === "ended") setEndedNote(endText(state.meta?.endedReason, state.meta?.client));
    else if (shutDown.current === taskId && ready) {
      shutDown.current = null;
      setEndedNote(endText("server_shutdown", state.meta?.client));
    } else if (shutDown.current !== taskId) setEndedNote(null); // any other status: a fresh chat has begun (it may go starting -> idle between two renders)
  }, [taskId, ready, status, state.meta?.endedReason, state.meta?.client]);

  const act = (frame: ChatClientFrame): void => {
    if (!ready || !sock.send(frame)) setProblem({ text: "Not connected to the chat. Wait a moment and try again." });
  };

  // The draft is exactly what an unconfirmed send submitted: sending it again reuses that send's id, so the server can drop a duplicate (D-1).
  const sentKeys = draft.attachments.filter((a) => a.path !== null).map((a) => a.key).join();
  // Managed retries compare the transmitted text. Surrounding whitespace never reaches the server.
  // An id stands for one content: a changed draft is another message and needs another id.
  const sameDraft = (submitted: DraftSnapshot): boolean => sentKeys === submitted.keys.join() &&
    (managed ? draft.text.trim() === submitted.text.trim() : draft.text === submitted.text);
  const unchanged = unconfirmed !== null && sameDraft(unconfirmed.submitted);
  // The server may still be receiving the unconfirmed message while a chat starts or a turn runs: wait instead of inviting a duplicate.
  const holdUnconfirmed = unchanged && (status === "starting" || status === "running");

  const hasContent = (): boolean => draft.text.trim() !== "" || draft.paths().length > 0;
  /** One frame out. False only when the socket did not take it. */
  const transmit = (clientId: string): boolean => {
    const paths = draft.paths();
    const options = unchanged && unconfirmed ? unconfirmed.assistantOptions : assistantOptions;
    const frame: ChatClientFrame = { type: "send", text: draft.text.trim(), clientId, ...(paths.length > 0 ? { images: paths } : {}), ...(managed && options ? {assistantOptions:options} : {}) };
    if (new TextEncoder().encode(JSON.stringify(frame)).length > CHAT_INBOUND_FRAME_BYTES) { // the server would refuse it unread: say so here, send nothing (D-2)
      setProblem({ text: errorText("frame_too_large") });
      return true;
    }
    if (!sock.send(frame)) return false;
    setProblem(null);
    setUnconfirmed(null);
    setEndedNote(null);
    if (managed && paths.length) onCreatorSubmitted?.(draft.text,clientId,options,paths);
    else if (creator) onCreatorSubmitted?.(draft.text, clientId, options);
    setPending({ clientId, submitted: draft.snapshot(), assistantOptions:options, retry:managed && unchanged });
    return true;
  };

  /** Keep the press. Never beside an unconfirmed message: nothing is sent again by itself. */
  const wait = (clientId: string): void => {
    if (unconfirmed) { setProblem({ lost: true, text: LOST_TEXT }); return; }
    setProblem(null);
    armed.arm({ taskId, clientId, submitted: draft.snapshot() });
  };

  const send = (): void => {
    if (pending || closedTask || holdUnconfirmed || armed.intent.current || sock.connection === "refused" || !hasContent()) return;
    if (!sendable) { // the page is reconnecting: the press is kept, the text stays in the field (S-b)
      if (creator) { setProblem({ text: "Wait for the conversation to reconnect before sending." }); return; }
      wait(newClientId());
      return;
    }
    const clientId = unchanged && unconfirmed ? unconfirmed.clientId : managed ? assistantChatId() : newClientId();
    if (!transmit(clientId)) {
      if (creator) setProblem({ text: "Not sent. Wait for the conversation to reconnect." });
      else wait(clientId);
    } // the page looked ready, the socket was not
  };

  // What no waiting send survives (S-f); declared before the effect that sends it.
  const refused = sock.connection === "refused";
  useEffect(() => armed.drop, [taskId, armed.drop]);
  useEffect(() => { if (closedTask || refused) armed.drop(); }, [closedTask, refused, armed.drop]);

  // The waiting send goes out once the chat is ready (S-d).
  useEffect(() => {
    const waiting = armed.intent.current;
    if (!waiting) return;
    if (!sendable || draft.uploading) return;
    if (waiting.taskId !== taskId) { armed.drop(); return; }
    if (Date.now() > waiting.deadline) { armed.expire(); return; } // timers sleep in a hidden tab
    if (items.some((i) => i.kind === "user" && i.clientId === waiting.clientId)) { draft.consume(waiting.submitted); armed.drop(); return; }
    if (!hasContent()) { armed.drop(); return; }
    armed.intent.current = null; // taken before the write: a second run of this effect finds nothing
    // The field was edited while the send waited: the old id may stand for the old content already.
    const clientId = sameDraft(waiting.submitted) ? waiting.clientId : managed ? assistantChatId() : newClientId();
    if (transmit(clientId)) armed.drop();
    else armed.intent.current = waiting;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when readiness or what it compares against changes
  }, [sendable, items, draft.text, draft.uploading, taskId]);

  const managedSubmission = managed ? pending ?? (unchanged ? unconfirmed : null) : null;
  return { managedSubmission, connected, everConnected, closedTask, ready, status, pending, holdUnconfirmed, hasUnconfirmed: unconfirmed !== null, waiting: armed.waiting, cancelWaiting: armed.drop, problem, setProblem, endedNote, setEndedNote, act, send };
}
