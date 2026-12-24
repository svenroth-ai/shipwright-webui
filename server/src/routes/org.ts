/*
 * routes/org.ts — the plain-surface `/api/org/*` proxy (iterate spec Design
 * Notes, "Server-side proxy route"). Browser-facing mirror of
 * `external/org/routes.ts`'s secret-gated family, sharing its extracted
 * pure cores directly (no HTTP, no `registerXRoute` call — see "No
 * route-mount collision").
 *
 * Only the shared-secret gate is dropped (the browser is a first-party
 * caller of its own server); the host allowlist (`isAllowedOrgRouteHost`,
 * FR-04.38 Auflage 1, a PO-decided control independent of the secret) is
 * retained here as its own middleware, unchanged.
 *
 * Endpoints:
 *   GET /api/org/org-chart              — wraps `orgChartCore` verbatim: the
 *     assistants of `<leadsRoot>/leadwright.json`; 404 `leadwright_absent`
 *     is the presence signal the client hides every Leadwright surface on.
 *   GET /api/org/leads                  — composite roster (see
 *                                          `org-leads-composite.ts`).
 *   GET /api/org/file?path=<relpath>    — read-only, the SAME six-kind
 *     allowlist the gated route's GET uses (`resolveOrgAllowlistedTarget`).
 *     Backs the shared-documents block (the org's shared docs:
 *     conventions.md, principal.md, decision_log.md).
 *   (The charter PUT is gone since assistant-sessions WU B2: an assistant
 *   has a skill, not a charter, and Leadwright reads no charter file.)
 *   GET /api/org/leads/:leadId/{page,skill,control-status} — the assistant
 *     page's reads (WU 14B, `org-assistant.ts`).
 *   GET /api/org/domains — the shared domain vocabulary.
 *   (The new-assistant wizard's `/api/org/assistants*` routes are their own
 *   router, `org-assistant-wizard.ts`, mounted next to this one: WU 9A.)
 *   POST /api/org/leads/:leadId/learnings/list, GET /api/org/learning-fold-reminders
 *     — WU 10, `org-learnings.ts`.
 *   GET /api/org/archived, GET /api/org/archived/:leadId/restore-preview,
 *   POST /api/org/archived/:leadId/restore — the archived assistants and
 *     their restore (WU 14A, `org-archived.ts`). Every GET that runs
 *     Leadwright shares ONE limiter (`org-cli-read-gate.ts`).
 *   POST /api/org/leads/:leadId/beat-register/release,
 *   POST /api/org/decisions/countersign — the second and third browser
 *     writes; see `org-writes.ts`, which owns both (split out once this
 *     file crossed the 300-line convention).
 */

import { Hono, type MiddlewareHandler } from "hono";

import { isAllowedOrgRouteHost } from "../external/org/_helpers.js";
import { orgChartCore } from "../external/org/org-chart.js";
import { leadOrgInfoLookup } from "../external/org/org-chart-lookup.js";
import { stateFailureResponse, toOrgChartView } from "../external/org/assistants-view.js";
import { readLeadwrightState } from "../core/leadwright-state-reader.js";
import { orgFileReadCore, type OrgFileReadDeps } from "../external/org/file-read.js";
import type { OrgFileWriteDeps } from "../external/org/file-write.js";
import { buildLeadRosterEntry, type LeadRosterBuildDeps } from "./org-leads-composite.js";
import { buildOrgThreads, type TaskTitleLookup } from "./org-threads-composite.js";
import { buildOrgInventory, type OrgInventoryBuildDeps } from "./org-inventory-composite.js";
import { leadLearningsReadCore, type LeadDocReadDeps } from "../external/org/lead-doc-read.js";
import { auditLogCore, type AuditLogDeps } from "../external/org/audit-log.js";
import type { BeatRegisterLockOptions } from "../external/org/beat-register-release-core.js";
import { requireChartLead } from "./org-chart-lead-guard.js";
import { registerOrgWriteActions } from "./org-writes.js";
import { registerObservationEvidenceRoute } from "./org-observation-evidence.js";
import { registerPendingLearningsRoute } from "./org-pending-learnings.js";
import { registerObservationStatusRoute } from "./org-observation-status.js";
import { orgWriteGuard } from "./org-write-guard.js";
import { registerAssistantPageRoutes } from "./org-assistant.js";
import { registerLearningRoutes } from "./org-learnings.js";
import { registerAssistantItemsRoute } from "./org-approvals.js";
import type { WatchedSessions } from "./org-watcher-items.js";
import { registerWatchReadRoute } from "./org-watch.js";
import { registerAssistantMessagesRoute } from "./org-messages.js";
import { registerArchivedRoutes } from "./org-archived.js";
import { createCliReadLimiter } from "./org-cli-read-gate.js";
import { domainsCore, type TaskDomainLookup } from "../external/org/domains.js";
import type { LeadsRosterResponse } from "../types/org.js";

const NO_TASKS: TaskTitleLookup = { get: () => undefined };

export interface OrgApiRouterDeps {
  leadsRoot: string;
  /** The application's resolved bind host — passed through, never re-derived. */
  honoHost: string;
  /** Widest shared shape — file-write's core additionally needs `isFile()`. */
  lstatSync?: OrgFileWriteDeps["lstatSync"];
  openSync?: OrgFileReadDeps["openSync"];
  withDecisionsLock?: OrgFileWriteDeps["withDecisionsLock"];
  now?: () => Date;
  /** Beat-register release lock tuning — defaults to the same
   *  `DEFAULT_LOCK_OPTIONS` the secret-gated release route uses. */
  releaseLockOptions?: BeatRegisterLockOptions;
  /** FR-04.42 — task-title lookup for `GET /api/org/threads`. Omitted
   *  (e.g. in tests that don't exercise that route) falls back to raw
   *  taskIds instead of a real title. Also backs (W14)
   *  `GET /api/org/domains`' task-domain aggregation. */
  store?: TaskTitleLookup & TaskDomainLookup;
  /** The configured Leadwright checkout (the assistant page's CLI reads). */
  leadwrightCheckoutRoot?: string;
  /** WU 14A: the operator-route guard (built on the CORS policy, `external-routes-wiring.ts`) for the restore. */
  operatorRouteGuard?: MiddlewareHandler;
  /** WU 12: the watched sessions' tasks and transcripts (the Inbox's "already answered in the terminal"). */
  watchedSessions?: WatchedSessions;
}

export function createOrgApiRouter(deps: OrgApiRouterDeps): Hono {
  const app = new Hono();
  const { leadsRoot, honoHost } = deps;

  app.use("/api/org/*", async (c, next) => {
    if (!isAllowedOrgRouteHost(honoHost)) {
      return c.json({ error: "host_not_allowed" }, 403);
    }
    await next();
  });
  // Browser writes: refuse a cross-site request and a non-JSON POST (see org-write-guard.ts).
  app.use("/api/org/*", orgWriteGuard);

  app.get("/api/org/org-chart", async (c) => {
    const result = orgChartCore({ leadsRoot });
    return c.json(result.body, result.status);
  });

  app.get("/api/org/leads", async (c) => {
    // ONE read of leadwright.json per request (assistant-sessions WU B2):
    // the chart and the per-assistant schedule/reports_to lookup come from
    // the same snapshot, so a Leadwright write between two reads can never
    // mix two versions in one roster.
    const read = readLeadwrightState(leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    const chart = toOrgChartView(read.state);
    const buildDeps: LeadRosterBuildDeps = {
      leadsRoot,
      lstatSync: deps.lstatSync,
      openSync: deps.openSync,
      now: deps.now,
    };
    const orgInfoFor = leadOrgInfoLookup(read.state);
    const leads = Object.entries(chart.leads).map(([leadId, lead]) =>
      buildLeadRosterEntry(buildDeps, leadId, lead, orgInfoFor(leadId)),
    );
    const body: LeadsRosterResponse = { leads };
    return c.json(body, 200);
  });

  // FR-04.42 (leadwright#35) — every lead's follow-up-card threads, keyed
  // by leadId, one call. A lead with no thread file (the overwhelming
  // default) simply has an empty array — see org-threads-composite.ts.
  app.get("/api/org/threads", async (c) => {
    const chart = orgChartCore({ leadsRoot });
    if (chart.status !== 200) {
      return c.json(chart.body, chart.status);
    }
    const body = buildOrgThreads(
      { leadsRoot, lstatSync: deps.lstatSync, store: deps.store ?? NO_TASKS },
      Object.keys(chart.body.leads),
    );
    return c.json(body, 200);
  });

  // iterate-2026-09-08-lead-inventory-page — every lead's last-night beats
  // (steps, unclaimed-effect warning) + authority panel, keyed by leadId,
  // one call. Mirrors /api/org/threads exactly; see org-inventory-composite.ts.
  app.get("/api/org/inventory", async (c) => {
    const chart = orgChartCore({ leadsRoot });
    if (chart.status !== 200) {
      return c.json(chart.body, chart.status);
    }
    const buildDeps: OrgInventoryBuildDeps = {
      leadsRoot,
      lstatSync: deps.lstatSync,
      openSync: deps.openSync,
      now: deps.now,
    };
    const body = buildOrgInventory(buildDeps, Object.keys(chart.body.leads));
    return c.json(body, 200);
  });

  app.get("/api/org/file", async (c) => {
    const result = orgFileReadCore(
      { leadsRoot, openSync: deps.openSync },
      c.req.query("path"),
    );
    if (result.kind === "json") {
      return c.json(result.body, result.status);
    }
    for (const [key, value] of Object.entries(result.headers)) {
      c.header(key, value);
    }
    return c.body(new Uint8Array(result.body), result.status);
  });

  // Every `:leadId`-scoped route below shares ONE chart-membership check —
  // see `org-chart-lead-guard.ts` for the full rationale (moved there once
  // this file crossed the 300-line convention).
  const chartLeadDeps = { leadsRoot };

  app.get("/api/org/leads/:leadId/learnings", async (c) => {
    const leadId = c.req.param("leadId");
    const gate = requireChartLead(c, leadId, chartLeadDeps);
    if (!gate.ok) return gate.response;
    const leadDeps: LeadDocReadDeps = { leadsRoot, openSync: deps.openSync };
    // The assistant's own learnings_path (WU B2), never a guessed default:
    // a read that fails, or an assistant gone since the gate, answers as such.
    const read = readLeadwrightState(leadsRoot, { openSync: deps.openSync });
    if (!read.ok) {
      const failure = stateFailureResponse(read);
      return c.json(failure.body, failure.status);
    }
    const learningsPath = read.state.assistants?.[leadId]?.learnings_path;
    if (typeof learningsPath !== "string") {
      return c.json({ error: "unknown_lead", detail: "leadId is not a chart entry" }, 403);
    }
    // Leadwright resolves learnings_path below the assistant's own folder <leadsRoot>/<id>/ (its
    // lib/assistant-org.ts assistantLearningsRelPath; found by WU 10's real-CLI probe), so this read does too.
    // leadLearningsReadCore's path guards confine it to that folder, not just to leadsRoot (WU 14C). The reader's
    // schema already refuses a drive letter, a leading slash or backslash and `..` in learnings_path.
    // Leadwright also turns backslashes into `/` (assistantLearningsRelPath), so both name the same file on any host.
    const result = leadLearningsReadCore(leadDeps, leadId, learningsPath.replace(/\\/g, "/"));
    if (result.kind === "json") {
      return c.json(result.body, result.status);
    }
    for (const [key, value] of Object.entries(result.headers)) {
      c.header(key, value);
    }
    return c.body(new Uint8Array(result.body), result.status);
  });

  app.get("/api/org/leads/:leadId/audit", async (c) => {
    const leadId = c.req.param("leadId");
    const gate = requireChartLead(c, leadId, chartLeadDeps);
    if (!gate.ok) return gate.response;
    const auditDeps: AuditLogDeps = { leadsRoot, openSync: deps.openSync };
    const beforeRaw = c.req.query("before");
    const limitRaw = c.req.query("limit");
    const result = auditLogCore(auditDeps, {
      leadId,
      before: beforeRaw !== undefined ? Number(beforeRaw) : undefined,
      limit: limitRaw !== undefined ? Number(limitRaw) : undefined,
    });
    return c.json(result.body, result.status);
  });

  registerObservationEvidenceRoute(app, deps);
  registerObservationStatusRoute(app, deps);
  registerPendingLearningsRoute(app, deps);
  registerOrgWriteActions(app, {
    leadsRoot,
    leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot,
    operatorGuard: deps.operatorRouteGuard,
    lstatSync: deps.lstatSync,
    withDecisionsLock: deps.withDecisionsLock,
    now: deps.now,
    releaseLockOptions: deps.releaseLockOptions,
  });
  // assistant-sessions WU 14B — the assistant page's reads (see org-assistant.ts).
  // One limiter for every org read that runs Leadwright. This router is mounted once per server
  // (external/org/mount.ts), so its cap is the server's cap; a second mount would double it.
  const cliReads = createCliReadLimiter();
  registerAssistantPageRoutes(app, { leadsRoot, openSync: deps.openSync, leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot, cliReads });
  registerArchivedRoutes(app, {
    leadsRoot,
    openSync: deps.openSync,
    leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot,
    cliReads,
    operatorRouteGuard: deps.operatorRouteGuard,
  });
  // assistant-sessions WU 10 — the learnings list and the Inbox's fold reminders (the fold itself: org-learnings.ts).
  // The list is a POST that may write Leadwright's reminder item. It runs through the shared read limiter (a cap on
  // live processes; concurrent lists of ONE assistant share one process, which is safe because the reply is a
  // deterministic projection of the file and the reminder write is idempotent). The fold, edit and remove POSTs
  // never use it. The reminders GET only reads leadwright.json.
  registerLearningRoutes(app, { leadsRoot, openSync: deps.openSync, leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot, cliReads });
  registerAssistantItemsRoute(app, { leadsRoot, openSync: deps.openSync, leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot, cliReads, watchedSessions: deps.watchedSessions }); // WU 6: what waits for the operator (WU 7: a message item reads its text; WU 12: a watcher item its question)
  registerAssistantMessagesRoute(app, { leadsRoot, openSync: deps.openSync, leadwrightCheckoutRoot: deps.leadwrightCheckoutRoot, cliReads }); // WU 7: the messages of an assistant
  registerWatchReadRoute(app, { leadsRoot, openSync: deps.openSync }); // WU 12: who watches a task
  // The shared domain vocabulary (the New Issue form's domain select).
  app.get("/api/org/domains", (c) => {
    const result = domainsCore({ leadsRoot, store: deps.store ?? { list: () => [] } });
    return c.json(result.body, result.status);
  });

  return app;
}
