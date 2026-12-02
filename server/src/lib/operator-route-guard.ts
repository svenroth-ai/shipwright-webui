/*
 * operator-route-guard.ts — the guard in front of every route that acts with
 * Leadwright's operator secret (assistant-sessions WU B2, brief 5c). WU 4A1
 * and every later operator route mount it; the CLI call behind such a route
 * is `runLeadwrightOperatorCli` (core/leadwright-cli-client.ts).
 *
 * The browser path rule (operator decision 2026-12-01, plain-http Tailscale):
 *   - `Sec-Fetch-Site` PRESENT: it must be `same-origin` (a browser's own
 *     fetch from this page; `none`, `same-site` and `cross-site` are refused),
 *     and the `Origin` must be one the server's trusted-origin policy trusts.
 *   - `Sec-Fetch-Site` ABSENT: accepted only when an `Origin` header is
 *     present and trusted. A browser sends Fetch Metadata only to secure
 *     contexts (HTTPS or localhost), so a phone on plain
 *     `http://<host>.ts.net:<port>` sends none; its `Origin` is all there is.
 *     No Origin and no Sec-Fetch-Site (plain curl, a script) is refused.
 * The policy is `resolveTrustedOrigins` (explicit WEBUI_TRUSTED_ORIGINS, the
 * `tailscale` profile's *.ts.net + Tailscale IP, loopback by default), the
 * same object the CORS gate uses, never a new list, so approving from the
 * phone over Tailscale MagicDNS keeps working. A JSON content type is
 * required by `orgWriteGuard` / the route itself, not here.
 * Otherwise 403 `operator_route_refused` with the reason, before any handler
 * (and so before the CLI) runs.
 *
 * Every call through the guard (passed or refused) is audited with its
 * User-Agent (one JSON line; the sink is injectable, the default appends to
 * `<dataDir>/operator-route-audit.jsonl`).
 *
 * Under `HONO_HOST` / `SHIPWRIGHT_NETWORK_PROFILE=open` the policy trusts any
 * Origin, so the guard reduces to "an Origin header is present and
 * Sec-Fetch-Site is absent or same-origin and, when absent, names this server's own host", which a deliberate caller sends
 * too. Do not run operator routes in that mode.
 *
 * Not an authentication. Both headers can be forged by a deliberate caller
 * running as the same OS user (curl sends any header); the guard stops a
 * drive-by browser page and naive scripted calls only. The real boundary (a
 * separate OS user or a peer-process check) is a later item, recorded in
 * the WU B2 decision.
 */
import { appendFileSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";

import type { MiddlewareHandler } from "hono";

import type { TrustedOriginPolicy } from "./resolveTrustedOrigins.js";

export type OperatorRouteRefusal = "sec_fetch_site_not_same_origin" | "origin_missing" | "origin_untrusted" | "origin_host_mismatch";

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

export interface OperatorRouteGuardDeps {
  policy: TrustedOriginPolicy;
  audit: OperatorRouteAuditSink;
  now?: () => Date;
}

/**
 * With no Sec-Fetch-Site (a browser sends none to a plain-http page) the
 * browser cannot say "same-origin", so the guard works it out: the trusted
 * Origin must be this server's own host and port, the Host the request
 * arrived on. A page on another tailnet host (also a trusted *.ts.net name)
 * is refused; DNS rebinding is covered by the policy check beside it.
 */
function originNamesThisHost(origin: string, host: string | undefined): boolean {
  if (host === undefined || host === "") return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export function createOperatorRouteGuard(deps: OperatorRouteGuardDeps): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    let reason: OperatorRouteRefusal | undefined;
    if (site !== undefined && site !== "same-origin") reason = "sec_fetch_site_not_same_origin";
    else if (origin === undefined || origin === "") reason = "origin_missing";
    else if (!deps.policy.isAllowed(origin)) reason = "origin_untrusted";
    else if (site === undefined && !originNamesThisHost(origin, c.req.header("host"))) reason = "origin_host_mismatch";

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
