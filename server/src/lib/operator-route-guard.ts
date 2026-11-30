/*
 * operator-route-guard.ts — the guard in front of every route that acts with
 * Leadwright's operator secret (assistant-sessions WU B2, brief 5c). WU 4A1
 * and every later operator route mount it; the CLI call behind such a route
 * is `runLeadwrightOperatorCli` (core/leadwright-cli-client.ts).
 *
 * A request passes only when BOTH hold:
 *   - `Sec-Fetch-Site: same-origin` (a browser's own fetch from this page;
 *     absent, `none`, `same-site` and `cross-site` are all refused), and
 *   - an `Origin` header the server's EXISTING trusted-origin policy trusts
 *     (`resolveTrustedOrigins`: explicit WEBUI_TRUSTED_ORIGINS, the
 *     `tailscale` profile's *.ts.net + Tailscale IP, loopback by default).
 *     It is the same policy object the CORS gate uses, never a new list, so
 *     approving from the phone over Tailscale MagicDNS keeps working.
 * Otherwise 403 `operator_route_refused` with the reason, before any handler
 * (and so before the CLI) runs.
 *
 * Every call through the guard — passed or refused — is audited with its
 * User-Agent (one JSON line; the sink is injectable, the default appends to
 * `<dataDir>/operator-route-audit.jsonl`).
 *
 * Consequence, open operator decision (WU B2): browsers send Fetch Metadata
 * (Sec-Fetch-Site) only to potentially trustworthy origins, i.e. HTTPS or
 * localhost. A plain-http, non-localhost origin therefore NEVER passes,
 * even when its Origin is trusted: a phone at http://<machine>.ts.net:5173
 * is refused. Phones need HTTPS (e.g. the Tailscale HTTPS serve setup), or
 * the operator decides on a different rule before 4A1/6 mount this guard.
 *
 * Not an authentication. Both headers can be forged by a deliberate caller
 * running as the same OS user (curl sends any header); the guard stops a
 * drive-by browser page and naive scripted calls only. The real boundary (a
 * separate OS user or a peer-process check) is a later item, recorded in
 * the WU B2 decision.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import type { MiddlewareHandler } from "hono";

import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

export type OperatorRouteRefusal = "sec_fetch_site_not_same_origin" | "origin_missing" | "origin_untrusted";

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

/** The default sink: one JSON line per call in the WebUI's own data folder. */
export function fileOperatorRouteAudit(dataDir: string): OperatorRouteAuditSink {
  const file = path.join(dataDir, OPERATOR_ROUTE_AUDIT_FILE);
  return (entry) => {
    mkdirSync(dataDir, { recursive: true });
    appendFileSync(file, `${JSON.stringify(entry)}\n`, "utf8");
  };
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
    let reason: OperatorRouteRefusal | undefined;
    if (site !== "same-origin") reason = "sec_fetch_site_not_same_origin";
    else if (origin === undefined || origin === "") reason = "origin_missing";
    else if (!deps.policy.isAllowed(origin)) reason = "origin_untrusted";

    let audited = true;
    try {
      deps.audit({
        at: (deps.now ?? (() => new Date()))().toISOString(),
        method: c.req.method,
        path: c.req.path.slice(0, MAX_HEADER_CHARS),
        outcome: reason === undefined ? "passed" : "refused",
        ...(reason !== undefined ? { reason } : {}),
        origin: clip(origin),
        secFetchSite: clip(site),
        userAgent: clip(c.req.header("user-agent")),
      });
    } catch (err) {
      audited = false;
      console.warn(JSON.stringify({ level: "warn", error: "operator_route_audit_failed", detail: String(err).slice(0, 200) }));
    }

    // A refusal stays a 403 even unaudited; a call that would act is stopped
    // when its audit line cannot be written (fail closed).
    if (reason !== undefined) return c.json({ error: "operator_route_refused", reason }, 403);
    if (!audited) return c.json({ error: "operator_route_audit_unavailable" }, 503);
    return next();
  };
}
