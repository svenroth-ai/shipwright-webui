/*
 * operator-route-guard.ts — the guard in front of every route that acts with
 * Leadwright's operator secret (assistant-sessions WU B2, brief 5c). WU 4A1
 * and every later operator route mount it; the CLI call behind such a route
 * is `runLeadwrightOperatorCli` (core/leadwright-cli-client.ts).
 *
 * A request passes only when it meets the browser path rule (operator
 * decisions 2026-12-01 and 2026-12-02, WU 4A3):
 *   - `Sec-Fetch-Site` PRESENT: it must be `same-origin` (`none`, `same-site`
 *     and `cross-site` are refused), and the `Origin` must be one the
 *     server's trusted-origin policy trusts (`policy.isAllowed`). A browser
 *     sets this header itself, so a foreign page cannot claim same-origin.
 *   - `Sec-Fetch-Site` ABSENT: browsers send Fetch Metadata only to secure
 *     contexts (https, localhost), so a phone on plain http sends none and
 *     its `Origin` is all there is. That Origin must then be one of the
 *     WebUI's OWN origins (`policy.isOwnOrigin`: scheme + host + the real
 *     WebUI port, see resolveTrustedOrigins.ts), not merely trusted: a page
 *     on another port of this machine or on another tailnet host is refused.
 *     Under a policy that trusts any Origin (`HONO_HOST`, open profile) the
 *     Origin proves nothing and the request is refused.
 *   - No Origin is refused, except a safe GET/HEAD that carries
 *     `Sec-Fetch-Site: same-origin` (a browser omits Origin on a same-origin
 *     GET); such a passed GET is not audited, so a poll writes no line.
 * The policy is `resolveTrustedOrigins` (explicit WEBUI_TRUSTED_ORIGINS, the
 * `tailscale` profile, loopback by default), the same object the CORS gate
 * uses, never a new list. A JSON content type is required by `orgWriteGuard`
 * / the route itself, not here.
 * Otherwise 403 `operator_route_refused` with the reason, before any handler
 * (and so before the CLI) runs.
 *
 * A route whose action must never ride on the Origin alone (`trust set`
 * permanently removes the human confirmation) calls
 * `refuseWithoutFetchMetadata(c)` after the guard: no `Sec-Fetch-Site` is
 * 403 `sec_fetch_site_missing`, audited through the same sink.
 *
 * Every POST through the guard (passed or refused) and every refused GET is
 * audited with its User-Agent (one JSON line; the sink is injectable, the
 * default appends to `<dataDir>/operator-route-audit.jsonl`).
 *
 * Not an authentication. Both headers can be forged by a deliberate caller
 * running as the same OS user (curl sends any header); the guard stops a
 * drive-by browser page and naive scripted calls only. The real boundary (a
 * separate OS user or a peer-process check) is a later item, recorded in
 * the WU B2 decision.
 */
import { appendFileSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";

import type { Context, MiddlewareHandler } from "hono";

import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

export type OperatorRouteRefusal = "sec_fetch_site_not_same_origin" | "sec_fetch_site_missing" | "origin_missing" | "origin_untrusted";

/** Every reason the guard (and `refuseWithoutFetchMetadata`) can answer; the start contract lists them. */
export const OPERATOR_ROUTE_REFUSALS: readonly OperatorRouteRefusal[] = ["sec_fetch_site_not_same_origin", "sec_fetch_site_missing", "origin_missing", "origin_untrusted"];

const SAFE_METHODS = new Set(["GET", "HEAD"]);
/** Set by the guard on a passed request: records a later, route-level refusal in the same audit sink. */
const LATE_REFUSAL = "operatorRouteLateRefusal";
type LateRefusal = (reason: OperatorRouteRefusal) => void;
declare module "hono" {
  interface ContextVariableMap {
    operatorRouteLateRefusal: LateRefusal;
  }
}

export interface OperatorRouteAuditEntry {
  at: string;
  method: string;
  path: string;
  outcome: "passed" | "refused";
  reason?: OperatorRouteRefusal;
  origin: string | null;
  secFetchSite: string | null;
  userAgent: string | null;
}

/** Throws when the entry could not be recorded. */
export type OperatorRouteAuditSink = (entry: OperatorRouteAuditEntry) => void;

export const OPERATOR_ROUTE_AUDIT_FILE = "operator-route-audit.jsonl";
const MAX_HEADER_CHARS = 300;

function clip(value: string | undefined): string | null {
  return value === undefined ? null : value.slice(0, MAX_HEADER_CHARS);
}

/** Size at which the audit file is rotated to `<file>.1` (the previous `.1` is replaced). */
export const OPERATOR_ROUTE_AUDIT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The default sink: one JSON line per call in the WebUI's own data folder.
 * Refused calls are audited too, so a foreign page could grow the file with
 * no-cors requests (WU B2 doubt review); WU 4A1 bounds it.
 *
 * The sink counts the bytes it wrote; it never asks the file system for a
 * size and then acts on the path (CodeQL js/file-system-race). Its first
 * write starts a new live file (the previous run's file becomes `<file>.1`),
 * so the count is exact from then on; once it reaches `maxBytes` the live
 * file is renamed to `<file>.1` before the next line. At most two files of
 * at most `maxBytes` plus one line exist. The cost: every server start moves
 * the previous run's audit to `.1` and drops the `.1` before it. A failed
 * write or rename throws, so the guard answers 503 (fail closed).
 */
export function fileOperatorRouteAudit(dataDir: string, maxBytes = OPERATOR_ROUTE_AUDIT_MAX_BYTES): OperatorRouteAuditSink {
  const file = path.join(dataDir, OPERATOR_ROUTE_AUDIT_FILE);
  let written: number | null = null; // null: this sink has not started its live file yet
  return (entry) => {
    mkdirSync(dataDir, { recursive: true });
    if (written === null || written >= maxBytes) {
      try {
        renameSync(file, `${file}.1`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; // no live file yet: nothing to move
      }
      written = 0;
    }
    const line = `${JSON.stringify(entry)}\n`;
    appendFileSync(file, line, "utf8");
    written += Buffer.byteLength(line, "utf8");
  };
}

const sharedSinks = new Map<string, OperatorRouteAuditSink>();

/**
 * The ONE sink of a server process per data dir. Two sinks over the same file each start their own live file, so the second one's
 * first write would move the first one's lines to `.1` and both byte counts would be wrong. Every wiring takes its sink from here.
 */
export function sharedOperatorRouteAudit(dataDir: string): OperatorRouteAuditSink {
  const key = path.resolve(dataDir);
  let sink = sharedSinks.get(key);
  if (!sink) {
    sink = fileOperatorRouteAudit(dataDir);
    sharedSinks.set(key, sink);
  }
  return sink;
}

export interface OperatorRouteGuardDeps {
  policy: TrustedOriginPolicy;
  audit: OperatorRouteAuditSink;
  now?: () => Date;
}

export function createOperatorRouteGuard(deps: OperatorRouteGuardDeps): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    const safe = SAFE_METHODS.has(c.req.method);
    // A browser omits Origin on a same-origin GET; Sec-Fetch-Site (set by the browser itself) proves it. Not audited.
    if (safe && site === "same-origin" && (origin === undefined || origin === "")) return next();
    let reason: OperatorRouteRefusal | undefined;
    if (site !== undefined && site !== "same-origin") reason = "sec_fetch_site_not_same_origin";
    else if (origin === undefined || origin === "") reason = "origin_missing";
    else if (!deps.policy.isAllowed(origin)) reason = "origin_untrusted";
    // Without Sec-Fetch-Site the Origin alone is the proof. In "any" mode (HONO_HOST /
    // open profile) isAllowed accepts every Origin, so it proves nothing: refuse.
    else if (site === undefined && deps.policy.mode === "any") reason = "origin_untrusted";
    // Operator decision 2026-12-02: on that path only the WebUI's own origins count (exact scheme, host, port).
    else if (site === undefined && !deps.policy.isOwnOrigin(origin)) reason = "origin_untrusted";

    const record = (why: OperatorRouteRefusal | undefined): boolean => {
      try {
        deps.audit({
          at: (deps.now ?? (() => new Date()))().toISOString(),
          method: c.req.method,
          path: c.req.path.slice(0, MAX_HEADER_CHARS),
          outcome: why === undefined ? "passed" : "refused",
          ...(why !== undefined ? { reason: why } : {}),
          origin: clip(origin),
          secFetchSite: clip(site),
          userAgent: clip(c.req.header("user-agent")),
        });
        return true;
      } catch (err) {
        console.warn(JSON.stringify({ level: "warn", error: "operator_route_audit_failed", detail: String(err).slice(0, 200) }));
        return false;
      }
    };

    // A refusal stays a 403 even unaudited; a call that would act is stopped
    // when its audit line cannot be written (fail closed). A passed safe GET writes no line.
    if (reason !== undefined) {
      record(reason);
      return c.json({ error: "operator_route_refused", reason }, 403);
    }
    if (!safe && !record(undefined)) return c.json({ error: "operator_route_audit_unavailable" }, 503);
    c.set(LATE_REFUSAL, (why) => void record(why));
    return next();
  };
}

/**
 * For an action that must never ride on the Origin alone (operator decision
 * 2026-12-02: `trust set`). Call it in the handler, after the guard passed:
 * returns a 403 `sec_fetch_site_missing` response (audited through the
 * guard's sink) when the request carries no `Sec-Fetch-Site`, else
 * `undefined`. The guard already refused any value other than `same-origin`.
 * Fails closed (503) when the guard did not run in front of the route.
 */
export function refuseWithoutFetchMetadata(c: Context): Response | undefined {
  const lateRefusal: LateRefusal | undefined = c.get(LATE_REFUSAL);
  if (lateRefusal === undefined) return c.json({ error: "operator_route_unavailable" }, 503);
  if (c.req.header("sec-fetch-site") === "same-origin") return undefined;
  lateRefusal("sec_fetch_site_missing");
  return c.json({ error: "operator_route_refused", reason: "sec_fetch_site_missing" }, 403);
}
