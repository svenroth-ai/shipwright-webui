/*
 * chat-ws.ts — the WebSocket events of one chat connection (FR-01.86, AC-6, E-13).
 *
 * Opening attaches to the task's session: the first frame is the snapshot, then
 * live frames. Inbound messages are size-checked, parsed and handed to the manager
 * one at a time per connection, so a client's frames act in the order it sent them.
 * A client whose send buffer stays over the cap is closed (E-13); a dead peer is
 * reaped by the same ping/pong heartbeat the terminal uses.
 */
import type { WSContext, WSEvents } from "hono/ws";

import { startWsHeartbeat } from "../terminal/ws-heartbeat.js";
import { CHAT_LIMITS } from "./chat-limits.js";
import { parseClientFrame } from "./chat-frame-parse.js";
import type { ChatManager } from "./chat-manager.js";
import type { ChatSession } from "./chat-session.js";
import { ChatRefusal, type ChatServerFrame } from "./chat-types.js";

const WS_OPEN = 1;
/** Frames a socket may have queued or running at once; past it the socket is closed. */
export const MAX_FRAMES_IN_FLIGHT = 16;
const CLOSE_TRY_AGAIN_LATER = 1013;

/** True (and the socket closed with 1013) when the client's send buffer is over the cap (E-13). */
export function closeIfTooSlow(ws: Pick<WSContext, "raw" | "close">): boolean {
  const raw = ws.raw as { readyState?: number; bufferedAmount?: number } | undefined;
  if (raw?.readyState !== undefined && raw.readyState !== WS_OPEN) return false;
  if ((raw?.bufferedAmount ?? 0) <= CHAT_LIMITS.clientBufferBytes) return false;
  ws.close(CLOSE_TRY_AGAIN_LATER, "client too slow");
  return true;
}

/** The buffer is also checked on a timer: a client that stopped reading while the chat is quiet is still caught. */
export const BUFFER_WATCH_MS = 5_000;
export function startBufferWatch(ws: Pick<WSContext, "raw" | "close">, ms = BUFFER_WATCH_MS): () => void {
  const timer = setInterval(() => { if (closeIfTooSlow(ws)) clearInterval(timer); }, ms);
  (timer as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}

function sendFrame(ws: WSContext, frame: ChatServerFrame): void {
  const raw = ws.raw as { readyState?: number } | undefined;
  if (raw?.readyState !== undefined && raw.readyState !== WS_OPEN) return;
  if (closeIfTooSlow(ws)) return;
  try {
    ws.send(JSON.stringify(frame));
  } catch {
    /* a socket that is closing: the close event detaches */
  }
}

const errorFrame = (e: ChatRefusal): ChatServerFrame => ({ type: "error", code: e.code, message: e.message });

export function chatWsEvents(manager: ChatManager, taskId: string): WSEvents {
  let detach: (() => void) | null = null;
  let stopBeat: (() => void) | null = null;
  let session: ChatSession | null = null;
  let stopWatch: (() => void) | null = null;
  let chain: Promise<void> = Promise.resolve();
  let inFlight = 0;
  let closed = false;
  const cleanup = (): void => {
    closed = true;
    detach?.();
    detach = null;
    stopBeat?.();
    stopBeat = null;
    stopWatch?.();
    stopWatch = null;
  };
  return {
    onOpen(_evt, ws) {
      const att = manager.attach(taskId, (frame) => sendFrame(ws, frame), () => { try { ws.close(1000, "chat ended"); } catch { /* already closing */ } });
      detach = att;
      session = att.session;
      stopBeat = startWsHeartbeat(ws);
      stopWatch = startBufferWatch(ws);
    },
    onMessage(evt, ws) {
      const data = evt.data;
      const raw = typeof data === "string" ? data : data instanceof ArrayBuffer ? Buffer.from(data).toString("utf8") : null;
      if (inFlight >= MAX_FRAMES_IN_FLIGHT) {
        sendFrame(ws, errorFrame(new ChatRefusal("too_many_frames", "too many frames at once")));
        closed = true;
        ws.close(CLOSE_TRY_AGAIN_LATER, "too many frames");
        return;
      }
      // end and stop are idempotent and must be able to cancel this socket's own start that is still awaiting
      // on the chain, so they run beside it, not behind it.
      let urgent: ReturnType<typeof parseClientFrame> | null = null;
      try { urgent = raw === null ? null : parseClientFrame(raw); } catch { urgent = null; }
      if (urgent && (urgent.type === "end" || urgent.type === "stop") && session && !closed) {
        const frame = urgent;
        void manager.handle(taskId, frame, session).then((refusal) => { if (refusal) sendFrame(ws, errorFrame(refusal)); }, () => undefined);
        return;
      }
      inFlight++;
      chain = chain.then(async () => {
        try {
          if (closed) return; // the socket is gone: nothing queued behind it may act
          if (!session) throw new ChatRefusal("session_ended", "no session");
          if (raw === null) throw new ChatRefusal("invalid_frame", "text frames only");
          const refusal = await manager.handle(taskId, parseClientFrame(raw), session);
          if (refusal) sendFrame(ws, errorFrame(refusal));
        } catch (err) {
          if (err instanceof ChatRefusal) sendFrame(ws, errorFrame(err));
          else sendFrame(ws, { type: "error", code: "invalid_frame", message: "internal error" });
        } finally {
          inFlight--;
        }
      });
    },
    onClose: cleanup,
    onError: cleanup,
  };
}
