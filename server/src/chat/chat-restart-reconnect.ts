/*
 * chat-restart-reconnect.ts — after a server start, the chats that were running with Remote Control on connect again without a
 * message (FR-01.86, iterate-2026-12-22-chat-stays-reachable, R-2 to R-4).
 *
 * Only what the record of running chats holds (chat-live-record.ts), so never a chat that had ended before; only through
 * `startForRemote` (same gates, an earlier conversation, never another chat stopped for it, never beside a terminal); at most two
 * starting at once; one attempt each. The CLI wrote its session file up to the restart, so a chat waits until that file has been
 * quiet for the time the "open in another terminal" gate asks for: the gate stays as it is, and a file that is still written
 * to after that is refused like anywhere else.
 */
import { SESSION_BUSY_MS } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatLiveRecord } from "./chat-live-record.js";
import type { ChatManager } from "./chat-manager.js";
import { SETTLE_FALLBACK_MS } from "./chat-remote-start.js";

export const RECONNECT_CONCURRENCY = 2;
const SETTLE_POLL_MS = 100;
/** Past the quiet window by a little: the gate compares strictly. */
const QUIET_MARGIN_MS = 250;

type Manager = Pick<ChatManager, "remote" | "lifecycle" | "isLive" | "sessionOf" | "startForRemote">;
type Deps = Pick<ChatDeps, "getTask" | "findSession" | "now">;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });

const skipped = (taskId: string, reason: string): void => console.log(JSON.stringify({ level: "info", message: "chat not reconnected after restart", taskId, reason }));

async function quietMs(deps: Deps, taskId: string): Promise<number> {
  const uuid = deps.getTask(taskId)?.sessionUuid;
  const found = uuid ? await deps.findSession(uuid).catch(() => null) : null;
  const left = found ? SESSION_BUSY_MS - (deps.now() - found.mtimeMs) : 0;
  return left > 0 ? Math.min(left, SESSION_BUSY_MS) + QUIET_MARGIN_MS : 0;
}

/** The slot stays taken until the process has answered (or the settle fallback passed): a start is more than the spawn. */
async function settled(manager: Manager, taskId: string): Promise<void> {
  for (let waited = 0; waited <= SETTLE_FALLBACK_MS; waited += SETTLE_POLL_MS) {
    if (!manager.isLive(taskId) || manager.sessionOf(taskId)?.meta().status !== "starting") return;
    await sleep(SETTLE_POLL_MS);
  }
}

async function reconnect(manager: Manager, deps: Deps, taskId: string): Promise<void> {
  let reason = "error";
  const ok = await manager.startForRemote(taskId, { cause: "restart", refused: (code) => { reason = code; } }).catch(() => false);
  if (ok) return settled(manager, taskId);
  if (manager.isLive(taskId)) return;
  skipped(taskId, reason);
  manager.lifecycle.forget(taskId);
}

/**
 * Reads the record NOW, before the server takes requests: the chats' own choices go back into the Remote Control store, so a
 * switch-off made while one waits still wins. Nothing is written yet (a server that then fails to get its port leaves the file
 * alone). The returned function drops the entries with the wish off and starts the rest; call it once the server listens.
 * `ready` settles when the setting has been read.
 */
export function planReconnect(manager: Manager, record: ChatLiveRecord, deps: Deps, ready: () => Promise<unknown>): () => Promise<void> {
  const waiting: string[] = [];
  const off: string[] = [];
  for (const [taskId, w] of record.readAll()) {
    if (!w.wish) {
      off.push(taskId);
      continue;
    }
    if (w.own !== null) manager.remote.set(taskId, w.own);
    waiting.push(taskId);
  }
  return async () => {
    for (const taskId of off.splice(0)) {
      if (manager.isLive(taskId)) continue; // started by a message meanwhile: that start recorded it afresh
      skipped(taskId, "remote_off");
      record.remove(taskId);
    }
    if (waiting.length === 0) return;
    await ready().catch(() => undefined);
    let free = RECONNECT_CONCURRENCY;
    const queue: (() => void)[] = [];
    await Promise.all(waiting.splice(0).map(async (taskId) => {
      await sleep(await quietMs(deps, taskId));
      if (free > 0) free--;
      else await new Promise<void>((resolve) => queue.push(resolve));
      try {
        if (!manager.lifecycle.isClosed && !manager.lifecycle.isForgotten(taskId)) await reconnect(manager, deps, taskId);
      } finally {
        const next = queue.shift();
        if (next) next();
        else free++;
      }
    }));
  };
}
