/*
 * chat-image-serve.ts — the one way a stored image file leaves the chat (FR-01.86): the pasted-image route and the picture route
 * share it. Realpath folder guard (DO-NOT #10), ONE handle that answers "a regular file, not too large" and gives the bytes,
 * the type from the magic bytes, fixed headers. Null for every refusal: each route answers its own 404.
 */
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

import type { Context } from "hono";

import { MAX_IMAGE_BYTES, sniffImageKind, type ImageKind } from "../terminal/image-paste.js";
import { resolveInPastes } from "./chat-image-check.js";

const MIME: Record<ImageKind, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

/** The file `name` of the folder `dir` as an image response, or null. */
export async function serveImageFile(c: Context, dir: string, name: string): Promise<Response | null> {
  try {
    const resolved = resolveInPastes(dir, path.join(dir, name)); // resolved ONCE: the handle opens exactly this path, the file is checked on the handle
    if (resolved === null) return null;
    const handle = await open(resolved, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)); // non-blocking: a FIFO with a valid name cannot hang the open; isFile() below refuses it
    try {
      const st = await handle.stat();
      if (!st.isFile() || st.size > MAX_IMAGE_BYTES) return null;
      const bytes = Buffer.alloc(st.size);
      const { bytesRead } = await handle.read(bytes, 0, st.size, 0);
      const kind = sniffImageKind(bytes.subarray(0, bytesRead));
      if (!kind) return null;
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
    return null;
  }
}
