/*
 * chat-remote-routes.ts — the HTTP surface of Remote Control (FR-01.86, R-2, R-6).
 *
 *   GET  /api/chat/:taskId/remote   { state, detail?, canSwitch, mayBeLive, on, pending, own, canConnect }
 *   POST /api/chat/:taskId/remote   body { enabled: boolean }; sets the wish, answers with the same shape
 *
 * Both sit behind the `/api/chat/*` guard (the setting says chat, the origin checks) and refuse like the socket does. They talk
 * to the Remote Control store directly. A switch-on (or "Connect now", the same call) for a chat with an earlier conversation and no process
 * also starts the process without a message (chat-remote-start.ts, an explicit act only); any other case only stores the wish and connects
 * with the next message. `canConnect` tells the row it may offer "Connect now": wanted, no process, an earlier conversation.
 */
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { chatIneligibility } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatRemote } from "./chat-remote.js";
import { taskOverridesToTerminal } from "./task-view.js";

export interface ChatRemoteRoutesDeps {
  remote: ChatRemote;
  deps: Pick<ChatDeps, "getTask" | "classifyAssistant">;
  /** Start the chat's process without a message; false on any refusal (chat-manager.ts startForRemote). */
  start: (taskId: string) => Promise<boolean>;
  /** An earlier conversation exists and no process runs. */
  canConnect: (taskId: string) => Promise<boolean>;
}

/** The largest POST body read; `{"enabled":true}` is 16 bytes. */
const MAX_BODY_BYTES = 1024;
const STATUS: Record<string, ContentfulStatusCode> = { task_not_found: 404 };

/** The refusal code for a task Remote Control cannot be switched for, or null. The same refusals the socket gives. */
function refusalOf(d: ChatRemoteRoutesDeps["deps"], taskId: string): string | null {
  const task = d.getTask(taskId);
  if (!task) return "task_not_found";
  if (taskOverridesToTerminal(task)) return "task_view_terminal";
  const ineligible = chatIneligibility(task, d.classifyAssistant);
  if (ineligible) return ineligible.code;
  return task.state === "done" ? "task_done" : null;
}

export function mountRemoteRoutes(app: Hono, d: ChatRemoteRoutesDeps): void {
  /** The refusal answer, or null; used before reading AND right before the wish is stored (the task may change while the body is read). */
  const refuse = (c: Context, taskId: string): Response | null => {
    const code = refusalOf(d.deps, taskId);
    return code ? c.json({ error: code }, STATUS[code] ?? 409) : null;
  };
  /** The view plus whether the row may offer "Connect now". */
  const answer = async (taskId: string) => {
    const view = d.remote.view(taskId);
    return { ...view, canConnect: view.state === "waiting" && (await d.canConnect(taskId)) };
  };
  app.get("/api/chat/:taskId/remote", async (c) => {
    const taskId = c.req.param("taskId") ?? "";
    const refused = refuse(c, taskId);
    if (refused) return refused;
    return c.json(await answer(taskId));
  });

  app.post("/api/chat/:taskId/remote", async (c) => {
    const taskId = c.req.param("taskId") ?? "";
    const first = refuse(c, taskId);
    if (first) return first;
    const len = Number.parseInt(c.req.header("content-length") ?? "", 10);
    if (!Number.isFinite(len) || len <= 0) return c.json({ error: "content_length_required" }, 411);
    if (len > MAX_BODY_BYTES) return c.json({ error: "body_too_large" }, 413);
    const raw = await c.req.text().catch(() => "");
    if (raw.length > MAX_BODY_BYTES) return c.json({ error: "body_too_large" }, 413);
    let enabled: unknown;
    try {
      enabled = (JSON.parse(raw) as { enabled?: unknown } | null)?.enabled;
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    if (typeof enabled !== "boolean") return c.json({ error: "invalid_body", detail: "enabled must be true or false" }, 400);
    const again = refuse(c, taskId); // the task may have been closed or switched to the terminal while the body was read
    if (again) return again;
    const view = d.remote.set(taskId, enabled);
    if (enabled && view.state === "waiting") await d.start(taskId).catch(() => false); // never throws to the user: a refusal leaves "Connects with your next message"
    return c.json(await answer(taskId));
  });
}
