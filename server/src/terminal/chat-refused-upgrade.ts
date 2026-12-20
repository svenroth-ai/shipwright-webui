/*
 * chat-refused-upgrade.ts - a terminal upgrade the create gate refuses for a CHAT reason (FR-01.86, unit 4, R-16c).
 *
 * The replay-only branch closes cleanly (code 1000) and the client reconnects at once, which for a task shown as a
 * chat is a loop of refused attaches. A chat reason (the task is shown as a chat, a handover runs, a chat is live)
 * is answered with the dedicated close instead: code 4001 and the reason. The client re-reads the task and either
 * shows the chat or retries on the ordinary backoff schedule, never immediately. Only a task with NO pty is refused
 * here (attaching to an existing pty is never refused by this rule); done and launch-failed tasks keep their replay.
 */
import type { WSEvents } from "hono/ws";

import { chatCreateRefusal } from "../chat/chat-registry.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { VIEW_SWITCHED_CLOSE_CODE } from "./ws-sockets.js";

export async function chatRefusedUpgrade(task: ExternalTask, ptyExists: boolean): Promise<WSEvents<WebSocket> | null> {
  if (ptyExists || task.state === "done" || task.state === "launch_failed") return null;
  const reason = await chatCreateRefusal(task);
  if (reason === null) return null;
  return {
    onOpen(_evt, ws) {
      try {
        ws.close(VIEW_SWITCHED_CLOSE_CODE, reason);
      } catch {
        /* the socket is gone already */
      }
    },
  };
}
