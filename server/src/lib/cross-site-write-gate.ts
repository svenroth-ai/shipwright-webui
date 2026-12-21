/*
 * cross-site-write-gate.ts - the gates in front of every state-changing API request and the terminal's WebSocket
 * upgrade (FR-01.31, iterate-2026-12-20-terminal-routes-same-origin).
 *
 * Why: CORS decides who may READ an answer and blocks requests that need a preflight. A "simple" request (a
 * body-less POST, a text/plain body, a form or multipart body) needs none, so a page of another site reaches the
 * handler. The trusted-origin policy trusts whole families (every port on this computer, every *.ts.net host, under
 * `any` everything), so "trusted" is not "the WebUI's own page". Most handlers do not look at the caller; this does.
 *
 * Rule (a method other than GET, HEAD, OPTIONS, compared exactly, so a custom or odd-cased method is gated):
 *   1. Neither `Origin` nor `Sec-Fetch-Site`: PASS. A browser sends `Origin` on every such request of a page, so this
 *      is a local program (script, Leadwright service, test); no header check can stop a program that sets headers.
 *   2. `Sec-Fetch-Site` but no `Origin`: refused (`origin_missing`).
 *   3. An `Origin` the policy does not trust (`policy.isAllowed`; `null`, empty, malformed): `origin_untrusted`.
 *   4. A trusted Origin must also be the WebUI's own page: `Sec-Fetch-Site: same-origin` (else `not_same_origin`);
 *      without `Sec-Fetch-Site` (plain http from another device) an own origin (`policy.isOwnOrigin`) or an Origin
 *      whose scheme, host and port equal the browser's (else `origin_not_own`): `Host`, and with the Vite dev server in
 *      front (`viteDev`) also `X-Forwarded-Host` (the proxy rewrites `Host`; client/vite.config.ts sets that header on
 *      requests and upgrades). The browser's scheme is the first value of `X-Forwarded-Proto` (ws = http, wss = https,
 *      anything else no match), `http` when absent (Hono serves no TLS). Without it a page of another app at
 *      http://<name> would pass for the WebUI behind https://<name>. A browser page cannot set either header: a
 *      WebSocket handshake and a simple request carry none, and a preflight asking for one is refused (rule 5).
 *   5. A CORS preflight asking to send an `x-forwarded-*` header is refused BEFORE cors answers it
 *      (`forwarded_header_requested`), so a foreign page can never send that header.
 * A refusal is 403 `{ error: "cross_site_write_refused", reason }` before any handler, and in the request log.
 * The terminal upgrade (a GET that gives keyboard input to a shell) applies rules 2 to 4 and still refuses a missing
 * Origin. Not an authentication: a deliberate caller can set any header.
 * Read rule (GET and HEAD on /api/*, `decideCrossSiteRead`; the closed exemption list is READ_EXEMPT_ROUTES): `Sec-Fetch-Site` cross-site, same-site or unknown is
 * refused with 403 `{ error: "cross_site_read_refused" }`, because several GET handlers run programs or write state.
 */
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";

import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

export const CROSS_SITE_WRITE_REFUSALS = ["origin_missing", "origin_untrusted", "not_same_origin", "origin_not_own", "forwarded_header_requested"] as const;
export type CrossSiteWriteRefusal = (typeof CROSS_SITE_WRITE_REFUSALS)[number];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface WriteRequestHeaders {
  origin?: string | undefined;
  secFetchSite?: string | undefined;
  host?: string | undefined;
  forwardedHost?: string | undefined;
  forwardedProto?: string | undefined;
}

function hostParts(value: string): { hostname: string; port: string } | null {
  try {
    const u = new URL(`http://${value.trim()}`);
    return { hostname: u.hostname, port: u.port };
  } catch {
    return null;
  }
}

/** The scheme the browser used, from X-Forwarded-Proto (http when absent); null when the value is not usable. */
function browserScheme(forwardedProto: string | undefined): "http" | "https" | null {
  if (forwardedProto === undefined) return "http";
  const first = forwardedProto.split(",")[0]!.trim().toLowerCase();
  if (first === "http" || first === "ws") return "http";
  if (first === "https" || first === "wss") return "https";
  return null;
}

function originMatchesHost(origin: string, hosts: readonly (string | undefined)[], forwardedProto: string | undefined): boolean {
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  const scheme = browserScheme(forwardedProto);
  if (scheme === null || o.protocol !== `${scheme}:`) return false;
  return hosts.some((h) => {
    if (h === undefined || h === "") return false;
    const parts = hostParts(h);
    return parts !== null && parts.hostname === o.hostname && parts.port === o.port;
  });
}

/** Rules 2 to 4 for a request that carries an Origin or Sec-Fetch-Site: `undefined` = the WebUI's own page. */
function decideOwnPage(headers: WriteRequestHeaders, policy: TrustedOriginPolicy, viteDev: boolean): CrossSiteWriteRefusal | undefined {
  const { origin, secFetchSite: site } = headers;
  if (origin === undefined) return "origin_missing";
  if (!policy.isAllowed(origin)) return "origin_untrusted";
  if (site !== undefined) return site === "same-origin" ? undefined : "not_same_origin";
  if (policy.isOwnOrigin(origin)) return undefined;
  return originMatchesHost(origin, [headers.host, viteDev ? headers.forwardedHost : undefined], headers.forwardedProto) ? undefined : "origin_not_own";
}

/** Pure decision for an HTTP request: `undefined` passes, otherwise the closed-vocabulary reason. */
export function decideCrossSiteWrite(method: string, headers: WriteRequestHeaders, policy: TrustedOriginPolicy, viteDev: boolean): CrossSiteWriteRefusal | undefined {
  if (SAFE_METHODS.has(method)) return undefined;
  if (headers.origin === undefined && headers.secFetchSite === undefined) return undefined;
  return decideOwnPage(headers, policy, viteDev);
}

/**
 * The CLOSED list of read paths exempt from the read rule (exemption 2a): the design viewer's own files. The viewer
 * runs in a sandboxed frame with an opaque origin (design-review/serve.ts), so its relative stylesheets, scripts and
 * screens arrive as `cross-site`. The route serves only files below the project's designs folder through the path
 * guard, starts nothing and writes nothing. Matched on the raw request path: `/api/external/projects/<id>/designs/<file>`,
 * one project segment, a non-empty file part, no `.`/`..` segment, no encoded slash, backslash or dot. Adding an entry
 * means adding it to READ_EXEMPT_ROUTES and to the test that names the list.
 */
export const READ_EXEMPT_ROUTES = ["/api/external/projects/:projectId/designs/*"] as const;
// Matched segment by segment against the list itself (no RegExp built from data), so the list the test pins is the
// list the gate decides from: `:name` is one non-empty segment, a final `*` is one or more, anything else is literal.
function matchesExemptRoute(route: string, segments: string[]): boolean {
  const pattern = route.split("/").slice(1);
  for (let i = 0; i < pattern.length; i++) {
    const want = pattern[i]!;
    if (want === "*" && i === pattern.length - 1) return segments.length > i;
    if (segments[i] === undefined || (!want.startsWith(":") && want !== segments[i])) return false;
  }
  return segments.length === pattern.length;
}

export function isReadExemptPath(path: string): boolean {
  if (/%(?:2f|5c|2e|00)/i.test(path) || path.includes("\\")) return false;
  const segments = path.split("/").slice(1);
  if (!path.startsWith("/") || segments.some((seg) => seg === "" || seg === "." || seg === "..")) return false;
  return READ_EXEMPT_ROUTES.some((route) => matchesExemptRoute(route, segments));
}

/**
 * Read rule (iterate-2026-12-21-side-effect-get-same-site): true = refuse. A GET or HEAD whose `Sec-Fetch-Site` is
 * anything but same-origin / none (absent and empty pass: a local program, or plain http) is refused, so `cross-site`,
 * `same-site` (another port of this computer) and an unknown value (fail closed). Value compared exactly, like the write gate: another letter case is an unknown value and refused.
 */
export function decideCrossSiteRead(method: string, secFetchSite: string | undefined, path = ""): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  if (isReadExemptPath(path)) return false;
  return secFetchSite !== undefined && secFetchSite !== "" && secFetchSite !== "same-origin" && secFetchSite !== "none";
}

function readHeaders(c: Context): WriteRequestHeaders {
  return { origin: c.req.header("origin"), secFetchSite: c.req.header("sec-fetch-site"), host: c.req.header("host"), forwardedHost: c.req.header("x-forwarded-host"), forwardedProto: c.req.header("x-forwarded-proto") };
}

const refuse = (c: Context, reason: CrossSiteWriteRefusal) => c.json({ error: "cross_site_write_refused", reason }, 403);

export function createCrossSiteWriteGate(policy: TrustedOriginPolicy, viteDev: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (decideCrossSiteRead(c.req.method, c.req.header("sec-fetch-site"), c.req.path)) return c.json({ error: "cross_site_read_refused" }, 403);
    const reason = decideCrossSiteWrite(c.req.method, readHeaders(c), policy, viteDev);
    return reason === undefined ? next() : refuse(c, reason);
  };
}

/** Rule 5: a preflight that asks to send an x-forwarded-* header never reaches cors. */
export function createForwardedPreflightGuard(): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method === "OPTIONS" && (c.req.header("access-control-request-headers") ?? "").toLowerCase().includes("x-forwarded-")) {
      return refuse(c, "forwarded_header_requested");
    }
    return next();
  };
}

/**
 * Rule 7: the terminal upgrade's origin check, `(origin, context) => allowed`. A missing Origin is refused (as
 * before); otherwise rules 2 to 4 decide with the handshake's own headers.
 */
export function createTerminalUpgradeOriginCheck(policy: TrustedOriginPolicy, viteDev: boolean): (origin: string | null, c: Context) => boolean {
  return (origin, c) => origin !== null && decideOwnPage({ ...readHeaders(c), origin }, policy, viteDev) === undefined;
}

export interface CrossSiteGateOptions {
  viteDev: boolean;
  /** The request logger, mounted first so a refusal (also a refused preflight) is logged. */
  requestLogger: MiddlewareHandler;
}

/**
 * The ONE wiring (index.ts calls it, the tests call it): request log, the x-forwarded preflight guard, cors (the
 * same policy decides who may read), then the gate. Routes are registered after it.
 */
export function mountCrossSiteGates(app: Hono, policy: TrustedOriginPolicy, options: CrossSiteGateOptions): void {
  app.use("*", options.requestLogger);
  app.use("/api/*", createForwardedPreflightGuard());
  app.use("*", cors({ origin: (origin) => (origin && policy.isAllowed(origin) ? origin : null) }));
  app.use("/api/*", createCrossSiteWriteGate(policy, options.viteDev));
}
