/*
 * useArmedSend - a send pressed while the chat is not ready for sending (FR-01.86, S-b, S-f): an armed intent with a
 * ten second limit, not a frozen frame. The intent lives in a ref, so that whoever sends it takes it out BEFORE the
 * write and no second effect run can send it again; `waiting` follows it for the screen.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatEndReason } from "../../types/chatWire";
import type { DraftSnapshot } from "./useChatDraft";

export const WAITING_TEXT = "Sends as soon as the chat is connected.";
export const NOT_SENT_TEXT = "Not sent. The chat is not connected.";
/** The wait ended although the page is connected (a slow image upload, for one). */
export const NOT_SENT_CONNECTED_TEXT = "Not sent. Send it again.";
export const SEND_WAIT_MS = 10_000;

/** The end reasons after which the server always closes the socket (chat-manager.ts `endTask`): a send must wait for the next one (S-c). */
export const CLOSING_END_REASONS: ReadonlySet<ChatEndReason> = new Set(["stopped", "closed", "made_room", "task_closed", "view_switched", "idle_timeout", "task_taken", "server_shutdown"]);

export interface ArmedSend {
  taskId: string;
  clientId: string;
  deadline: number;
  /** The draft as it was at the press: what is cleared if the message turns out to have arrived. */
  submitted: DraftSnapshot;
  /** The socket that refused this send is still open: wait until it has gone. */
  needsFresh?: boolean;
}

export function useArmedSend(onExpired: () => void) {
  const intent = useRef<ArmedSend | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;

  const arm = useCallback((next: Omit<ArmedSend, "deadline">): void => {
    const at = Date.now() + SEND_WAIT_MS;
    intent.current = { ...next, deadline: at };
    setDeadline(at);
  }, []);
  const drop = useCallback((): void => {
    intent.current = null;
    setDeadline(null);
  }, []);
  const expire = useCallback((): void => {
    drop();
    expired.current();
  }, [drop]);

  useEffect(() => {
    if (deadline === null) return;
    const t = setTimeout(expire, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(t);
  }, [deadline, expire]);

  return { intent, waiting: deadline !== null, arm, drop, expire };
}
