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
import { staleRefusal } from "./chat-manager-entry.js";
import type { ChatManager } from "./chat-manager.js";
import type { ChatSession } from "./chat-session.js";
import type { TakeBackReply } from "./chat-take-back.js";
import { ChatRefusal, type ChatClientFrame, type ChatServerFrame } from "./chat-types.js";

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

/** An error for a refused `send` carries the send's client id, so the page can tell its own refusal from an unrelated one. */
const errorFrame = (e: ChatRefusal, frame?: ChatClientFrame | null): ChatServerFrame => ({ type: "error", code: e.code, message: e.message, ...(frame?.type === "send" && frame.clientId ? { clientId: frame.clientId } : {}) });

export function chatWsEvents(manager: Pick<ChatManager, "attachWhenReady" | "handle">, taskId: string): WSEvents {
  let detach: (() => void) | null = null;
  let stopBeat: (() => void) | null = null;
  let session: ChatSession | null = null;
  let stopWatch: (() => void) | null = null;
  let chain: Promise<void> = Promise.resolve();
  let inFlight = 0;
  let closed = false;
  /** The attach: it waits for the earlier conversation, so the first snapshot already holds it. Frames of the client queue behind it. */
  let ready: Promise<void> = Promise.resolve();
  /** Why the attach was refused: the page is told, and its frames are answered with the same code. */
  let refused: ChatRefusal | null = null;
  /** Answers this connection, also later; its identity is what a hand-back is reserved for. */
  let socket: WSContext | null = null;
  const reply: TakeBackReply = (frame) => { if (socket) sendFrame(socket, frame); };
  const cleanup = (): void => {
    closed = true;
    session?.msgs.takeBack.release(reply);
    detach?.();
    detach = null;
    stopBeat?.();
    stopBeat = null;
    stopWatch?.();
    stopWatch = null;
  };
  return {
    onOpen(_evt, ws) {
      stopBeat = startWsHeartbeat(ws);
      stopWatch = startBufferWatch(ws);
      ready = manager.attachWhenReady(taskId, (frame) => sendFrame(ws, frame), () => { try { ws.close(1000, "chat ended"); } catch { /* already closing */ } }).then((att) => {
        if (closed) { att(); return; } // the socket went away while the file was read: leave nothing attached
        detach = att;
        session = att.session;
      }).catch((err: unknown) => { // no session: a queued frame answers the refusal, or `session_ended`
        if (!(err instanceof ChatRefusal)) return;
        refused = err;
        if (!closed) sendFrame(ws, errorFrame(err));
      });
    },
    onMessage(evt, ws) {
      socket = ws;
      const data = evt.data;
      const raw = typeof data === "string" ? data : data instanceof ArrayBuffer ? Buffer.from(data).toString("utf8") : null;
      // Parse once: the chain gets the frame (or the parse error), never the raw text again.
      let parsed: ChatClientFrame | null = null;
      let parseError: unknown = raw === null ? new ChatRefusal("invalid_frame", "text frames only") : null;
      if (raw !== null) {
        try { parsed = parseClientFrame(raw); } catch (err) { parseError = err; }
      }
      // E-1: a ping is answered at once, beside the chain and outside the in-flight cap, so a slow start never starves liveness.
      if (parsed?.type === "ping") {
        sendFrame(ws, { type: "pong" });
        return;
      }
      // `end` is idempotent and must be able to cancel this socket's own start that is still awaiting on the chain,
      // so it runs beside it, before the in-flight cap. `stop` runs beside it only while the chat is `starting`
      // (no turn to interrupt, the chat is ended); otherwise it queues like any frame, so it acts on the turn a
      // `send` ahead of it started.
      // `end` before the attach is done (the earlier conversation is still being read) waits for it outside the in-flight count, so a burst of sends cannot crowd it out.
      if (parsed?.type === "end" && !session && !closed) {
        const frame = parsed;
        void ready.then(() => (session && !closed ? manager.handle(taskId, frame, session) : null)).then((refusal) => { if (refusal) sendFrame(ws, errorFrame(refusal)); }, () => undefined);
        return;
      }
      const beside = parsed !== null && session && !closed && (parsed.type === "end" || (parsed.type === "stop" && (session.meta().status === "starting" || session.handshaking())));
      if (parsed && beside && session) {
        void manager.handle(taskId, parsed, session).then((refusal) => { if (refusal) sendFrame(ws, errorFrame(refusal)); }, () => undefined);
        return;
      }
      if (inFlight >= MAX_FRAMES_IN_FLIGHT) {
        sendFrame(ws, errorFrame(new ChatRefusal("too_many_frames", "too many frames at once"), parsed));
        closed = true;
        ws.close(CLOSE_TRY_AGAIN_LATER, "too many frames");
        return;
      }
      inFlight++;
      chain = chain.then(async () => {
        try {
          await ready;
          if (closed) return; // the socket is gone: nothing queued behind it may act
          if (!session) {
            const gone = staleRefusal(parsed, reply);
            if (gone) throw refused ?? gone;
            return;
          }
          if (parsed === null) throw parseError;
          const refusal = await manager.handle(taskId, parsed, session, reply);
          if (refusal) sendFrame(ws, errorFrame(refusal, parsed));
        } catch (err) {
          if (err instanceof ChatRefusal) sendFrame(ws, errorFrame(err, parsed));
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
