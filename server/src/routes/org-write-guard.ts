/*
 * routes/org-write-guard.ts — the cross-site guard of the browser-facing org writes
 * (`/api/org/*` POST and PUT: countersign, reject, beat-register release, the new-assistant
 * wizard's two operator POSTs (org-assistant-wizard.ts); the charter PUT is gone since assistant-sessions WU B2). Same two rules as the reminder routes:
 *
 *   - a request the browser marks `Sec-Fetch-Site: cross-site` is refused (403): another
 *     website must not be able to make the operator's browser decide a proposal;
 *   - an `Origin: null` request is refused (403) in every trusted-origin mode (WU 7);
 *   - a POST needs a JSON content-type (415 otherwise): a cross-site "simple" POST
 *     (text/plain form, no preflight) would otherwise reach the handler, whose body parse is
 *     lenient about the type. Our own client always sends `application/json`.
 *
 * Not an authentication: a non-browser caller sets any header it likes. It closes the
 * drive-by browser path only. A PUT is never a "simple" request, so only the cross-site
 * rule applies to one.
 */

import type { MiddlewareHandler } from "hono";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const orgWriteGuard: MiddlewareHandler = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();
  // The literal opaque origin (a sandboxed design page, a data: URL) never writes, whatever the trusted-origin mode says:
  // over plain http it carries no fetch metadata, and in `any` mode CORS would otherwise let its preflight through (WU 7).
  if (c.req.header("origin")?.trim().toLowerCase() === "null") return c.json({ error: "origin_null_refused" }, 403);
  // Only a same-origin (or user-initiated, "none") request may write: "same-site" (another localhost port, e.g. a
  // preview dev server) and "cross-site" are refused. Absent header = non-browser or plain-http LAN: allowed.
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") return c.json({ error: "cross_site_refused" }, 403);
  if (c.req.method === "POST" && (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase() !== "application/json") {
    return c.json({ error: "unsupported_media_type" }, 415);
  }
  return next();
};
