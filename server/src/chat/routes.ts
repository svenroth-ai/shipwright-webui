/*
 * chat/routes.ts — the chat HTTP surface (FR-01.86, AC-1, AC-9, AC-13, E-8, E-9, E-20).
 *
 *   GET  /api/chat/:taskId/ws           WebSocket upgrade
 *   POST /api/chat/:taskId/paste-image  store an image, types nothing anywhere
 *   GET  /api/chat/:taskId/image/:name  a pasted image again (chat-image-route.ts)
 *   GET  /api/chat/:taskId/picture/:file  a picture Claude sent or a step returned (chat-picture-route.ts)
 *   GET/POST /api/chat/:taskId/remote   Remote Control state and switch (chat-remote-routes.ts)
 *   POST /api/chat/:taskId/older        an older section of the earlier conversation (chat-older-route.ts)
 *
 * Every refusal that rejects the UPGRADE is thrown inside the `upgradeWebSocket`
 * factory (a throw there rejects the HTTP upgrade; one inside `onOpen` only closes
 * an already-upgraded socket), same contract as terminal/routes.ts. Everything else
 * is reported as an `error` frame at start (chat-checks.ts).
 */
import type { Hono, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { UpgradeWebSocket } from "hono/ws";

import path from "node:path";
import { ImagePasteError, savePastedImage } from "../terminal/image-paste.js";
import { realCwdOf, upgradeRefusal } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatManager } from "./chat-manager.js";
import { mountImageRoute } from "./chat-image-route.js";
import { mountOlderRoute, type OlderRouteDeps } from "./chat-older-route.js";
import { mountPictureRoute } from "./chat-picture-route.js";
import { mountRemoteRoutes } from "./chat-remote-routes.js";
import { chatWsEvents } from "./chat-ws.js";
import { taskOverridesToTerminal } from "./task-view.js";

export interface ChatRoutesDeps {
  manager: ChatManager;
  deps: Pick<ChatDeps, "pastesDir"> & OlderRouteDeps;
  guard: MiddlewareHandler;
  upgradeWebSocket: UpgradeWebSocket<WebSocket, { onError: (err: unknown) => void }>;
  /** Central data dir for the task's (non-shared) project; null = paste under the cwd. */
  centralRootFor: (task: { projectId?: string; cwd?: string }) => string | null;
  pastesKeepLast?: number;
  /** Dedicated authoring content routes; the operator route binds its own socket. */
  creatorContentOnly?: boolean;
}

/** The HTTP status a refused upgrade answers with (a real answer, never a thrown 500). */
const UPGRADE_STATUS: Record<string, ContentfulStatusCode> = { task_not_found: 404, task_cwd_unresolvable: 404, folder_not_trusted: 403 };

const MAX_BODY = 9 * 1024 * 1024; // 8 MiB image + multipart envelope, as the terminal's paste route

export function createChatRoutes(d: ChatRoutesDeps) {
  return (app: Hono): Hono => {
    const prefix = d.creatorContentOnly ? "/api/org/skill-creator/chat" : "/api/chat";
    app.use(prefix + "/*", d.guard);
    if (!d.creatorContentOnly) mountRemoteRoutes(app, { remote: d.manager.remote, deps: d.deps, start: (id) => d.manager.startForRemote(id), canConnect: (id) => d.manager.canConnect(id), stopStarted: (id) => { d.manager.endRemoteOnlyStart(id); } });
    mountImageRoute(app, d.deps, prefix);
    mountPictureRoute(app, d.deps, prefix);
    mountOlderRoute(app, d.deps, prefix);

    if (!d.creatorContentOnly) app.get(
      "/api/chat/:taskId/ws",
      // Like the request guard before it: an unknown task or untrusted folder answers a JSON status, the upgrade never starts.
      async (c, next) => {
        const refusal = upgradeRefusal(d.deps, c.req.param("taskId") ?? "");
        if (refusal) return c.json({ error: refusal.code, ...(refusal.message ? { detail: refusal.message } : {}) }, UPGRADE_STATUS[refusal.code] ?? 403);
        // Unit 4 (R-7): the setting allowed it (the guard above), but THIS task was switched to the terminal.
        if (taskOverridesToTerminal(d.deps.getTask(c.req.param("taskId") ?? ""))) return c.json({ error: "task_view_terminal" }, 409);
        await next();
      },
      d.upgradeWebSocket(async (c) => {
        const taskId = c.req.param("taskId");
        if (!taskId) throw new Error("missing_task_id");
        const refusal = upgradeRefusal(d.deps, taskId); // the folder may have changed since the check above
        if (refusal) throw new Error(refusal.code);
        if (taskOverridesToTerminal(d.deps.getTask(taskId))) throw new Error("task_view_terminal"); // switched between the check above and now
        return chatWsEvents(d.manager, taskId);
      }),
    );

    app.post(prefix + "/:taskId/paste-image", async (c) => {
      const taskId = c.req.param("taskId") ?? "";
      const task = d.deps.getTask(taskId);
      if (!task) return c.json({ error: "task_not_found" }, 404);
      const cwd = realCwdOf(task);
      if (!cwd) return c.json({ error: "task_cwd_unresolvable" }, 404);
      return pasteImage(c,cwd,d.pastesKeepLast,d.centralRootFor(task) ?? undefined);
    });
    return app;
  };
}

export async function pasteImage(c: import("hono").Context, cwd:string, keepLast=20, centralDir?:string, retained?:ReadonlySet<string>) {
  const len = Number.parseInt(c.req.header("content-length") ?? "", 10);
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "content_length_required" }, 411);
  if (len > MAX_BODY) return c.json({ error: "image_too_large" }, 413);
  let file: unknown;
  try {
    file = (await c.req.parseBody()).image;
  } catch (err) {
    return c.json({ error: "invalid_multipart", detail: String((err as Error).message) }, 400);
  }
  if (!(file instanceof File)) return c.json({ error: "missing_image_field" }, 400);
  try {
    const result = await savePastedImage({
      cwd,
      bytes: new Uint8Array(await file.arrayBuffer()),
      keepLast: keepLast,
      centralDir, retained,
    });
    return c.json({ path: retained ? path.basename(result.absolutePath) : result.absolutePath, kind: result.kind });
  } catch (err) {
    if (err instanceof ImagePasteError) return c.json({ error: err.code, detail: err.message }, err.code === "image_too_large" ? 413 : 400);
    return c.json({ error: "internal_error" }, 500);
  }
}
