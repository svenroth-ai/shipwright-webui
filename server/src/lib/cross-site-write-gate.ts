/*
 * cross-site-write-gate.ts - the gate in front of every state-changing API
 * request (FR-01.31, iterate-2026-12-20-terminal-routes-same-origin).
 *
 * Why: CORS decides who may READ an answer and blocks requests that need a
 * preflight. A "simple" request (a body-less POST, a text/plain body, a form
 * or multipart body) needs none, so a page of another site reaches the
 * handler. Most handlers do not look at the caller, so the gate does it once.
 *
 * Rule (only for a method other than GET, HEAD, OPTIONS; mounted after CORS,
 * decided with the SAME trusted-origin policy object CORS uses):
 *   1. Neither `Origin` nor `Sec-Fetch-Site`: PASS. A browser sends `Origin`
 *      on every such request of a page, so this is a local program (a
 *      script, the Leadwright service, a test). No header check can stop a
 *      program that can set headers, so refusing it would only break callers.
 *   2. `Sec-Fetch-Site` but no `Origin`: refused (`origin_missing`).
 *   3. An `Origin` passes only when `policy.isAllowed(origin)` (`null`, the
 *      empty value and a malformed value are not trusted: `origin_untrusted`).
 *   4. Under the policy mode `any` the Origin proves nothing, so the request
 *      must also be same-origin: `Sec-Fetch-Site: same-origin`
 *      (else `not_same_origin`), or, when the browser sent no
 *      `Sec-Fetch-Site` (plain http from another device), the Origin's host
 *      and port equal the request's `Host` (else `origin_host_mismatch`).
 *      The Vite dev proxy rewrites `Host` (`changeOrigin`) and records the
 *      original in `X-Forwarded-Host` (`xfwd`), so that value counts too.
 * A refusal is 403 `{ error: "cross_site_write_refused", reason }` before any
 * handler runs. Not an authentication: a deliberate caller can set any header.
 */
import type { MiddlewareHandler } from "hono";

import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

export const CROSS_SITE_WRITE_REFUSALS = ["origin_missing", "origin_untrusted", "not_same_origin", "origin_host_mismatch"] as const;
export type CrossSiteWriteRefusal = (typeof CROSS_SITE_WRITE_REFUSALS)[number];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface WriteRequestHeaders {
  origin?: string | undefined;
  secFetchSite?: string | undefined;
  host?: string | undefined;
  forwardedHost?: string | undefined;
}

/** `host:port` of a Host header value, normalised to hostname + port (scheme default port is ""), or null when unreadable. */
function hostParts(value: string): { hostname: string; port: string } | null {
  try {
    const u = new URL(`http://${value.trim()}`);
    return { hostname: u.hostname, port: u.port };
  } catch {
    return null;
  }
}

function originMatchesHost(origin: string, hosts: readonly (string | undefined)[]): boolean {
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  return hosts.some((h) => {
    if (h === undefined || h === "") return false;
    const parts = hostParts(h);
    return parts !== null && parts.hostname === o.hostname && parts.port === o.port;
  });
}

/** Pure decision: `undefined` passes, otherwise the closed-vocabulary reason. */
export function decideCrossSiteWrite(method: string, headers: WriteRequestHeaders, policy: TrustedOriginPolicy): CrossSiteWriteRefusal | undefined {
  if (SAFE_METHODS.has(method.toUpperCase())) return undefined;
  const { origin, secFetchSite: site } = headers;
  if (origin === undefined && site === undefined) return undefined;
  if (origin === undefined) return "origin_missing";
  if (!policy.isAllowed(origin)) return "origin_untrusted";
  if (policy.mode !== "any") return undefined;
  if (site !== undefined) return site === "same-origin" ? undefined : "not_same_origin";
  return originMatchesHost(origin, [headers.host, headers.forwardedHost]) ? undefined : "origin_host_mismatch";
}

export function createCrossSiteWriteGate(policy: TrustedOriginPolicy): MiddlewareHandler {
  return async (c, next) => {
    const reason = decideCrossSiteWrite(
      c.req.method,
      {
        origin: c.req.header("origin"),
        secFetchSite: c.req.header("sec-fetch-site"),
        host: c.req.header("host"),
        forwardedHost: c.req.header("x-forwarded-host"),
      },
      policy,
    );
    if (reason !== undefined) return c.json({ error: "cross_site_write_refused", reason }, 403);
    return next();
  };
}
