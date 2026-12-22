/*
 * chat-image-route.ts — GET /api/chat/:taskId/image/:name: a sent image again after a reload (FR-01.86, unit 3a, E-1, E-2, R-7..R-9).
 *
 * What holds, each alone: the strict file name `savePastedImage` writes (PASTED_IMAGE_NAME), the realpath folder guard against the
 * pastes folder of THIS task's project (`resolveInPastes`), a regular file read through ONE handle (size cap and magic bytes come from
 * that handle), and one answer, 404 without a body, for every refusal, so the route never tells which names exist. The type of the
 * answer comes from the magic bytes, never from the name.
 *
 * No membership check against the session's messages (R-8): it would refuse valid images after a server restart. Accepted: a local
 * user who knows the name of an image pasted in ANOTHER task of the same project can load it (names carry a millisecond time and
 * 32 random bits).
 *
 * The origin half of the chat guard does not apply here (R-9): an <img> request carries no Origin, and on a phone over plain http no
 * Sec-Fetch-Site either. `imageReadVerdict` keeps the other halves (no trusted-any-origin policy, the chat setting) and instead
 * refuses a PRESENT Sec-Fetch-Site that is not same-origin or none; the answer carries Cross-Origin-Resource-Policy: same-origin.
 */
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

import type { Context, Hono } from "hono";

import { MAX_IMAGE_BYTES, PASTED_IMAGE_NAME, sniffImageKind, type ImageKind } from "../terminal/image-paste.js";
import { resolveInPastes } from "./chat-image-check.js";
import type { ChatDeps } from "./chat-deps.js";

const MIME: Record<ImageKind, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const IMAGE_PATH = /^\/api\/chat\/[^/]+\/image\/[^/]+$/;

/** True for the image read: a GET of exactly this shape. */
export const isImageRead = (c: Context): boolean => c.req.method === "GET" && IMAGE_PATH.test(c.req.path);

/** The refusal of the image read's own origin proof (replaces the operator guard's origin half), or null when it passes. */
export function imageReadVerdict(c: Context): Response | null {
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") return c.json({ error: "operator_route_refused", reason: "sec_fetch_site_not_same_origin" }, 403);
  return null;
}

const notFound = (c: Context) => c.body(null, 404);

export function mountImageRoute(app: Hono, deps: Pick<ChatDeps, "getTask" | "pastesDir">): void {
  app.get("/api/chat/:taskId/image/:name", async (c) => {
    const name = c.req.param("name") ?? "";
    if (!PASTED_IMAGE_NAME.test(name)) return notFound(c);
    const task = deps.getTask(c.req.param("taskId") ?? "");
    if (!task) return notFound(c);
    try {
      const dir = deps.pastesDir(task).dir;
      const resolved = resolveInPastes(dir, path.join(dir, name)); // resolved ONCE: the handle opens exactly this path, the file is checked on the handle
      if (resolved === null) return notFound(c);
      const handle = await open(resolved, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)); // non-blocking: a FIFO with a valid name cannot hang the open; isFile() below refuses it
      try {
        const st = await handle.stat();
        if (!st.isFile() || st.size > MAX_IMAGE_BYTES) return notFound(c);
        const bytes = Buffer.alloc(st.size);
        const { bytesRead } = await handle.read(bytes, 0, st.size, 0);
        const kind = sniffImageKind(bytes.subarray(0, bytesRead));
        if (!kind) return notFound(c);
        return c.body(new Uint8Array(bytes.subarray(0, bytesRead)), 200, {
          "Content-Type": MIME[kind],
          "Content-Length": String(bytesRead),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
          "Content-Disposition": "inline",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
      } finally {
        await handle.close();
      }
    } catch {
      return notFound(c);
    }
  });
}
