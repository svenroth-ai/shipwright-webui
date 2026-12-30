/*
 * external/tasks/_list-response.ts — the polled task list, sent cheaply: an
 * ETag over the exact body (an unchanged list is a bodyless 304; the browser
 * serves its own copy to `fetch`), gzip for the rest.
 *
 * No invalidation exists or is needed: the body is built from live state on
 * every request and the tag is its hash, so a changed list can never match.
 * Only the gzip bytes are remembered, keyed by that same hash.
 */

import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

import type { Context } from "hono";

const gzipAsync = promisify(gzip);
/** A few filter variants are polled side by side; older entries fall out. */
const KEEP_COMPRESSED = 4;
const MIN_COMPRESS_BYTES = 1024;
const compressed = new Map<string, Uint8Array<ArrayBuffer>>();

export async function sendListJson(c: Context, payload: unknown): Promise<Response> {
  const json = JSON.stringify(payload);
  const etag = `W/"${createHash("sha1").update(json).digest("base64url")}"`;
  c.header("ETag", etag);
  c.header("Cache-Control", "private, no-cache"); // revalidate on every poll
  c.header("Vary", "Accept-Encoding", { append: true });
  if (c.req.header("if-none-match")?.split(",").some((t) => t.trim() === etag)) return c.body(null, 304);
  c.header("Content-Type", "application/json");
  const gzipOk = /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(c.req.header("accept-encoding") ?? "");
  if (!gzipOk || json.length < MIN_COMPRESS_BYTES) return c.body(json, 200);
  let bytes = compressed.get(etag);
  if (!bytes) {
    bytes = new Uint8Array(await gzipAsync(json, { level: 1 }));
    compressed.set(etag, bytes);
    if (compressed.size > KEEP_COMPRESSED) compressed.delete(compressed.keys().next().value as string);
  }
  c.header("Content-Encoding", "gzip");
  return c.body(bytes, 200);
}
