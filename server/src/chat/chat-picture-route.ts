/*
 * chat-picture-route.ts — GET /api/chat/:taskId/picture/:file: a picture of the task's own picture folder (FR-01.86).
 *
 * The strict name, the task, the realpath folder guard against THIS task's folder and one handle (chat-image-serve.ts).
 * Every refusal is the same 404 without a body and without caching. The origin proof is the image read's (chat-guard.ts).
 */
import type { Context, Hono } from "hono";

import type { ChatDeps } from "./chat-deps.js";
import { serveImageFile } from "./chat-image-serve.js";
import { PICTURE_NAME } from "./chat-pictures.js";

const PICTURE_PATH = /^\/api\/chat\/[^/]+\/picture\/[0-9a-f]{32}\.(png|jpg|webp|gif)$/;

/** True for the picture read: a GET of exactly this shape, name pattern included. */
export const isPictureRead = (c: Context): boolean => c.req.method === "GET" && PICTURE_PATH.test(c.req.path);

const refused = (c: Context) => c.body(null, 404, { "Cache-Control": "no-store" });

export function mountPictureRoute(app: Hono, deps: Pick<ChatDeps, "getTask" | "picturesDir">, prefix = "/api/chat"): void {
  app.get(prefix + "/:taskId/picture/:file", async (c) => {
    const file = c.req.param("file") ?? "";
    const task = deps.getTask(c.req.param("taskId") ?? "");
    if (!task || !PICTURE_NAME.test(file)) return refused(c);
    let dir: string | null;
    try {
      dir = deps.picturesDir(task);
    } catch {
      return refused(c);
    }
    return (dir === null ? null : await serveImageFile(c, dir, file)) ?? refused(c);
  });
}
