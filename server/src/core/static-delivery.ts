/*
 * Static delivery of the built client (iterate-2026-12-07-frontend-delivery-performance,
 * FR-01.38).
 *
 * - Compressed delivery: `serveStatic({ precompressed: true })` picks the `.br`
 *   / `.gz` sibling the client build wrote (client/build/precompress.mjs).
 * - Cache policy is decided on the URL path (`c.req.path`), never on the
 *   file-system path (which carries backslashes on Windows): everything under
 *   `/assets/` is content-hashed and cached for a year, everything else
 *   (the shell, manifest, icons) is revalidated on each visit.
 * - A missing `/assets/*` file is a 404, never the HTML shell.
 * - `/sw.js` is the build's service worker, revalidated like the shell; the kill switch (core/sw-kill.ts) swaps it.
 * - ONE shell handler serves `index.html` (with its compressed variants) for
 *   `/`, `/index.html` and every client route.
 */

import { serveStatic } from "@hono/node-server/serve-static";
import type { Context, MiddlewareHandler } from "hono";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isServiceWorkerKilled, KILL_WORKER_SOURCE } from "./sw-kill.js";
import { APP_CSP, DNS_PREFETCH_HEADER, DNS_PREFETCH_OFF } from "./app-csp.js";

export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
export const REVALIDATE_CACHE = "no-cache";
/** Images and fonts outside /assets/ (not content-hashed, rarely change): one day. */
export const ONE_DAY_CACHE = "public, max-age=86400";
const ONE_DAY_EXT = /\.(png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i;

/** True for `/assets` and everything below it, case-insensitive. */
export function isAssetPath(urlPath: string): boolean {
  return /^\/assets(\/|$)/i.test(urlPath);
}

/**
 * Cache-Control for a request URL path (never the file-system path). Hashed `/assets/` files are
 * immutable; images and fonts elsewhere are cached for a day; everything else (the shell, manifest,
 * scripts, data) is revalidated. Nothing outside `/assets/` is ever immutable.
 */
export function cachePolicyFor(urlPath: string): string {
  if (urlPath.startsWith("/assets/")) return IMMUTABLE_CACHE;
  return ONE_DAY_EXT.test(urlPath) ? ONE_DAY_CACHE : REVALIDATE_CACHE;
}

const VARY_AE = /(^|,)\s*accept-encoding\s*(,|$)/i;

/** Make sure `Vary` names Accept-Encoding exactly once on a finished Response. */
function ensureVaryOnResponse(res: Response): void {
  if (!VARY_AE.test(res.headers.get("Vary") ?? "")) {
    res.headers.append("Vary", "Accept-Encoding");
  }
}

/**
 * Never served: a path with a dot-segment (`/.delivery.json`, `/assets/.x`) or a
 * raw precompressed sibling (`/index.html.br`, `/assets/x.js.gz`). Siblings are
 * only ever reached through Accept-Encoding negotiation.
 */
export function isBlockedPath(urlPath: string): boolean {
  return urlPath.split("/").some((seg) => seg.startsWith(".")) || /\.(br|gz)$/i.test(urlPath);
}

function acceptedEncodings(c: Context): Set<string> {
  const raw = c.req.header("Accept-Encoding") ?? "";
  return new Set(raw.split(",").map((e) => e.split(";")[0]!.trim().toLowerCase()));
}

export interface StaticDelivery {
  /** Mount as `app.use("/*", ...)`: files, shell for `/` and `/index.html`, asset 404. */
  files: MiddlewareHandler;
  /** Mount as `app.get("*", ...)`: the shell for every client route. */
  fallback: MiddlewareHandler;
}

/** A refused or missing static file: JSON 404 that no cache (browser or proxy) may keep. */
function notFound(c: Context): Response {
  c.header("Cache-Control", "no-store");
  return c.json({ error: "Not found" }, 404);
}

/** `killed` is read on every request, so a changed environment (after a server restart) is seen without rebuilding the delivery. */
export function createStaticDelivery(root: string, killed: () => boolean = () => isServiceWorkerKilled()): StaticDelivery {
  const indexPath = path.join(root, "index.html");

  async function sendShell(c: Context): Promise<Response | undefined> {
    const accepted = acceptedEncodings(c);
    let encoding: string | undefined;
    let body: Buffer | undefined;
    for (const [enc, ext] of [["br", ".br"], ["gzip", ".gz"]] as const) {
      if (!accepted.has(enc)) continue;
      try {
        body = await readFile(indexPath + ext);
        encoding = enc;
        break;
      } catch {
        /* no such sibling: try the next encoding */
      }
    }
    if (!body) {
      try {
        body = await readFile(indexPath);
      } catch {
        return undefined;
      }
    }
    c.header("Content-Type", "text/html; charset=UTF-8");
    c.header("Content-Security-Policy", APP_CSP);
    c.header(DNS_PREFETCH_HEADER, DNS_PREFETCH_OFF);
    c.header("Cache-Control", REVALIDATE_CACHE);
    c.header("Vary", "Accept-Encoding", { append: true });
    if (encoding) c.header("Content-Encoding", encoding);
    c.header("Content-Length", String(body.length));
    return c.req.method === "HEAD" ? c.body(null, 200) : c.body(new Uint8Array(body), 200);
  }

  const inner = serveStatic({ root, precompressed: true });

  const files: MiddlewareHandler = async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    // Lower-case: a case-insensitive file system finds index.html under any spelling.
    const spelled = c.req.path.toLowerCase();
    if (spelled === "/" || spelled === "/index.html") {
      return (await sendShell(c)) ?? next();
    }
    if (c.req.path === "/sw.js" && killed()) {
      c.header("Content-Type", "text/javascript; charset=UTF-8");
      c.header("Cache-Control", REVALIDATE_CACHE);
      return c.req.method === "HEAD" ? c.body(null, 200) : c.body(KILL_WORKER_SOURCE, 200);
    }
    if (isBlockedPath(c.req.path)) return notFound(c);
    let passed = false;
    const res = await inner(c, async () => {
      passed = true;
    });
    if (!passed && res) {
      res.headers.set("Cache-Control", cachePolicyFor(c.req.path));
      // Every file too: a file system has more spellings for index.html than the check above knows.
      res.headers.set("Content-Security-Policy", APP_CSP);
      res.headers.set(DNS_PREFETCH_HEADER, DNS_PREFETCH_OFF);
      ensureVaryOnResponse(res);
      return res;
    }
    // A build without a worker answers 404, never the shell as HTML. A browser alone does not drop an installed worker for
    // that; the worker checks `/sw.js` itself (client/build/sw-template.js removeIfRetired) and removes itself.
    if (isAssetPath(c.req.path) || c.req.path === "/sw.js") return notFound(c);
    return next();
  };

  const fallback: MiddlewareHandler = async (c, next) => {
    if (c.req.path.startsWith("/api/") || c.req.path === "/sw.js" || isAssetPath(c.req.path) || isBlockedPath(c.req.path)) return next();
    return (await sendShell(c)) ?? next();
  };

  return { files, fallback };
}
