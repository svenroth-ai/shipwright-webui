/*
 * external/task-view/routes.ts - POST /api/external/tasks/:id/view (FR-01.86, unit 4, R-2, R-6).
 *
 *   body { view: "chat" | "terminal", confirm?: boolean }
 *
 * The one writer of the per-task `view` field (CLAUDE.md DO-NOT #6: stored through the task store and its
 * lock). BOTH directions sit behind the operator route guard (a foreign page must not end a running answer or
 * stop a shell with a simple cross-site POST) and need a JSON content type (415 otherwise, so a `text/plain`
 * form post never reaches the handler). Nothing else guards the way to the terminal (a broken chat must never
 * block the way out); the way to the chat adds the chat's own origin verdict, because it re-enables a
 * process-starting surface.
 */
import type { Context, Hono, MiddlewareHandler } from "hono";

import { chatAnswerOpenNow, chatOperatorGuard, chatOriginAllows, chatSessionRefusal, chatViewFacts } from "../../chat/chat-registry.js";
import { endChatForTask } from "../../chat/chat-registry.js";
import type { SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { closeTerminalSockets } from "../../terminal/ws-sockets.js";
import { switchTaskView, type HandoverChat, type HandoverPty } from "./handover.js";

export const registryHandoverChat: HandoverChat = {
  isLive: (taskId) => chatSessionRefusal(taskId) !== null,
  endTask: endChatForTask,
  facts: chatViewFacts,
  answerOpenNow: chatAnswerOpenNow,
};

export interface TaskViewRouteDeps {
  store: SdkSessionsStore;
  ptyManager: HandoverPty;
  /** Test seams; the defaults read the installed chat engine. */
  chat?: HandoverChat;
  guard?: MiddlewareHandler;
  originAllows?: (c: Context) => Promise<boolean>;
  closeSockets?: (taskId: string) => void;
  waitMs?: number;
  pollMs?: number;
}

export function registerTaskView(app: Hono, deps: TaskViewRouteDeps): void {
  app.post("/api/external/tasks/:id/view", deps.guard ?? chatOperatorGuard, async (c) => {
    if (!/^application\/json\b/i.test(c.req.header("content-type") ?? "")) return c.json({ error: "unsupported_media_type", detail: "send application/json" }, 415);
    const body = (await c.req.json().catch(() => ({}))) as { view?: unknown; confirm?: unknown };
    if (body.view !== "chat" && body.view !== "terminal") return c.json({ error: "invalid_view", detail: 'view must be "chat" or "terminal".' }, 400);
    if (body.view === "chat" && !(await (deps.originAllows ?? chatOriginAllows)(c))) return c.json({ error: "origin_refused" }, 403);
    const res = await switchTaskView(
      { store: deps.store, pty: deps.ptyManager, chat: deps.chat ?? registryHandoverChat, closeTerminalSockets: deps.closeSockets ?? ((id) => void closeTerminalSockets(id)), waitMs: deps.waitMs, pollMs: deps.pollMs },
      c.req.param("id"),
      body.view,
      body.confirm === true,
    );
    return c.json(res.body, res.status);
  });
}
