/*
 * useChatSocket — the one WebSocket of a mounted chat pane (FR-01.86, AC-9, E-1, E-2, E-3, E-5, E-22).
 *
 * - Reconnects on EVERY close with the shared backoff and never starts a process by itself: only a
 *   `send` frame does that, on the server. After an end the answer of the next upgrade decides.
 * - After a connect that never opened, a plain GET of the same route tells whether the server
 *   refused for a known reason (folder not trusted, chat off, ...): that stops the schedule, shows
 *   the text and re-arms on "Try again" or when the window gets focus again. Anything else is
 *   transient and the schedule goes on.
 * - Liveness is the shared controller (ping / pong, refocus probe, wake detector); the chat
 *   protocol answers `ping` with `pong` (E-1).
 * - Frames are applied in batches per animation frame; a snapshot replaces the state (reducer).
 * - A double mount (StrictMode) leaves exactly one live socket: the cleanup closes its own socket
 *   and every handler ignores a socket that is no longer the current one.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { nextReconnectDelay, createConnectWatchdog } from "../../hooks/wsReconnectSchedule";
import { attachWsLiveness } from "../../hooks/wsLiveness";
import type { ChatClientFrame, ChatServerFrame } from "../../types/chatWire";
import { applyFrames, INITIAL_CHAT_STATE, socketOpened, type ChatState } from "./chatReducer";
import { parseUpgradeRefusal, type UpgradeRefusal } from "../../lib/chatRefusalText";

const UNEXPLAINED_LIMIT = 3;
export const ADDRESS_TEXT = "This address is not allowed to open a chat. Open the Command Center from its own address.";

export type ChatConnection = "connecting" | "open" | "disconnected" | "refused";

type Action = { t: "frames"; frames: ChatServerFrame[] } | { t: "opened" };
const reduce = (s: ChatState, a: Action): ChatState => (a.t === "opened" ? socketOpened(s) : applyFrames(s, a.frames));

export interface ChatSocket {
  state: ChatState;
  connection: ChatConnection;
  refusal: UpgradeRefusal | null;
  /** True when the frame went out on an open socket. The caller still waits for `state.ready` before acting (E-5). */
  send(frame: ChatClientFrame): boolean;
  /** "Try again": leave a refusal and connect now. */
  retry(): void;
}

export interface AssistantConversationScope { assistantId: string; contextId?: string; contextRevision?: number }

export function chatHttpUrl(taskId: string, creator: boolean, conversation?: AssistantConversationScope): string {
  const prefix = conversation ? "/api/org/assistant-chats" : creator ? "/api/org/skill-creator/chat" : "/api/chat";
  const query = new URLSearchParams();
  if (conversation) {
    query.set("assistantId", conversation.assistantId);
    if (conversation.contextId !== undefined) query.set("contextId", conversation.contextId);
    if (conversation.contextRevision !== undefined) query.set("contextRevision", String(conversation.contextRevision));
  }
  return `${prefix}/${encodeURIComponent(taskId)}/ws${query.size ? `?${query}` : ""}`;
}

function socketUrl(http: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${http}`;
}


export function useChatSocket(taskId: string, creator = false, conversation?: AssistantConversationScope): ChatSocket {
  const http = chatHttpUrl(taskId, creator, conversation);
  const [state, dispatch] = useReducer(reduce, INITIAL_CHAT_STATE);
  const [connection, setConnection] = useState<ChatConnection>("connecting");
  const [refusal, setRefusal] = useState<UpgradeRefusal | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let refused = false;
    let unexplained = 0; // connects in a row that never opened while the server answered a plain GET without naming a refusal
    let queue: ChatServerFrame[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const flush = (): void => {
      if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
      if (rafId !== null && typeof cancelAnimationFrame === "function") { cancelAnimationFrame(rafId); rafId = null; }
      if (queue.length === 0) return;
      const frames = queue;
      queue = [];
      dispatch({ t: "frames", frames });
    };
    const scheduleFlush = (): void => {
      if (flushTimer !== null) return;
      flushTimer = setTimeout(flush, 100); // a hidden tab pauses animation frames; this keeps the queue bounded
      if (typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(flush);
    };

    const liveness = attachWsLiveness({
      getSocket: () => socketRef.current,
      openState: 1,
      isReplayOnly: () => refused,
      isCancelled: () => cancelled,
      rearmBudget: () => { attempt = 0; },
      reconnect: () => connect(),
    });
    const watchdog = createConnectWatchdog({
      connectingState: 0,
      isCancelled: () => cancelled,
      isCurrent: (ws) => ws === socketRef.current,
    });

    const scheduleReconnect = (): void => {
      if (cancelled || refused || timer !== null) return;
      const delay = nextReconnectDelay(attempt++);
      timer = setTimeout(() => { timer = null; connect(); }, delay);
    };

    const checkRefusal = async (): Promise<void> => {
      try {
        const res = await fetch(http, { method: "GET", headers: { Accept: "application/json" } });
        const body: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        const found = parseUpgradeRefusal(res.status, body);
        if (found) {
          refused = true;
          setRefusal(found);
          setConnection("refused");
          return;
        }
        // The server is up and answers the route, yet the handshake never opens (a page opened from an address the
        // server does not accept gets 403 at the upgrade only): after three in a row say so instead of "reconnecting" for ever (R-14).
        if (res.status < 500 && ++unexplained >= UNEXPLAINED_LIMIT) {
          refused = true;
          setRefusal({ code: "address_not_allowed", text: ADDRESS_TEXT, final: false });
          setConnection("refused");
          return;
        }
      } catch {
        /* no answer: transient */
      }
      if (!cancelled) scheduleReconnect();
    };

    function connect(): void {
      if (cancelled) return;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      const prior = socketRef.current;
      if (prior && prior.readyState <= 1) return; // one live (or connecting) socket at a time
      refused = false;
      setRefusal(null);
      let opened = false;
      const ws = new WebSocket(socketUrl(http));
      socketRef.current = ws;
      watchdog.arm(ws);
      ws.addEventListener("open", () => {
        if (socketRef.current !== ws || cancelled) return;
        opened = true;
        attempt = 0;
        unexplained = 0;
        watchdog.clear();
        flush();
        dispatch({ t: "opened" });
        setConnection("open");
        liveness.onConnected();
      });
      ws.addEventListener("message", (e) => {
        if (socketRef.current !== ws || cancelled) return;
        liveness.noteInbound();
        let frame: ChatServerFrame;
        try {
          frame = JSON.parse(String((e as MessageEvent).data)) as ChatServerFrame;
        } catch {
          return;
        }
        queue.push(frame);
        scheduleFlush();
      });
      ws.addEventListener("close", () => {
        if (socketRef.current !== ws) return;
        socketRef.current = null;
        watchdog.clear();
        liveness.onDisconnected();
        if (cancelled) return;
        flush();
        setConnection("disconnected");
        if (opened) scheduleReconnect(); // an end or a lost link: the next upgrade's answer decides (E-2)
        else void checkRefusal(); // never opened: read the reason with a plain GET (E-3)
      });
      ws.addEventListener("error", () => { /* the close event follows and decides */ });
    }

    retryRef.current = () => {
      if (cancelled) return;
      attempt = 0;
      unexplained = 0;
      refused = false;
      setRefusal(null);
      setConnection("connecting");
      connect();
    };
    const onFocus = (): void => { if (refused) retryRef.current(); };
    window.addEventListener("focus", onFocus);
    connect();

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      if (flushTimer !== null) clearTimeout(flushTimer);
      if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      window.removeEventListener("focus", onFocus);
      watchdog.clear();
      liveness.dispose();
      const ws = socketRef.current;
      socketRef.current = null;
      try { ws?.close(); } catch { /* already gone */ }
    };
  }, [http]);

  const send = useCallback((frame: ChatClientFrame): boolean => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }, []);
  const retry = useCallback(() => retryRef.current(), []);
  return { state, connection, refusal, send, retry };
}
