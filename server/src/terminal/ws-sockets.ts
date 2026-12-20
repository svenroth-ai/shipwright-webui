/*
 * ws-sockets.ts - the open terminal sockets of each task, so the server can close them with a reason the client
 * recognises (FR-01.86, unit 4). The chat <-> terminal switch closes a task's sockets with `view_switched` after it
 * killed the pty: a tab that stays on the terminal then does NOT reconnect (a reconnect would create a new shell
 * while the stored view is the chat) and follows the stored view instead. Nothing else reads this registry; the pty
 * manager, the replay and the snapshot paths are untouched (CLAUDE.md rules 20 to 22, 29).
 */
export const VIEW_SWITCHED_CLOSE_CODE = 4001;
export const VIEW_SWITCHED_CLOSE_REASON = "view_switched";

interface TrackedSocket {
  readyState?: number;
  close(code?: number, reason?: string): void;
  /** The underlying socket of Hono's WSContext; its close and error events untrack the socket. */
  raw?: { addEventListener?(type: string, cb: () => void, opts?: { once?: boolean }): void };
}

const sockets = new Map<string, Set<TrackedSocket>>();
const OPEN = 1;

/** Remember a socket of the task; sockets that are already closing or closed are dropped on the way. */
export function trackTerminalSocket(taskId: string, ws: TrackedSocket): void {
  let set = sockets.get(taskId);
  if (!set) sockets.set(taskId, (set = new Set()));
  for (const s of set) if (s.readyState !== undefined && s.readyState > OPEN) set.delete(s);
  set.add(ws);
  const untrack = () => {
    const now = sockets.get(taskId);
    now?.delete(ws);
    if (now?.size === 0) sockets.delete(taskId); // no empty keys
  };
  ws.raw?.addEventListener?.("close", untrack, { once: true });
  ws.raw?.addEventListener?.("error", untrack, { once: true });
}

/** Test seam: how many tasks have tracked sockets. */
export function trackedTaskCount(): number {
  return sockets.size;
}

/** Close every open terminal socket of the task with the reason the client treats as "do not reconnect". Never throws. */
export function closeTerminalSockets(taskId: string, code = VIEW_SWITCHED_CLOSE_CODE, reason = VIEW_SWITCHED_CLOSE_REASON): number {
  const set = sockets.get(taskId);
  sockets.delete(taskId);
  let closed = 0;
  for (const s of set ?? []) {
    if (s.readyState !== undefined && s.readyState > OPEN) continue;
    try {
      s.close(code, reason);
      closed++;
    } catch {
      /* a socket that cannot be closed is gone already */
    }
  }
  return closed;
}
