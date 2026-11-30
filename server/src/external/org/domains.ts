/*
 * external/org/domains.ts — GET /api/external/org/domains
 * (iterate-2026-09-07-leadwright-setup-wizard, W14).
 *
 * The ONE shared domain vocabulary: the union of every domain already on
 * the org chart (since assistant-sessions WU B1: every non-archived
 * assistant id in `leadwright.json`, an assistant's domain being its id)
 * and every domain already used by a backlog card (webui's task store
 * `domain` field) — closing the defect at its source (both the wizard's
 * domain select and `LeadwrightFields.tsx`'s converted select read from
 * this single route, never two independently-drifting lists).
 *
 * `unclaimedCounts[domain]` mirrors leadwright's own claim predicate
 * (`isClaimableByLead`, lib/lead-task-extension.ts: `state === "draft" &&
 * task.domain === leadDomain && !task.claimToken`) so the count the wizard
 * shows on domain selection means exactly what leadwright will actually
 * hand that lead — never a webui re-derivation of that judgment.
 */
import type { Hono } from "hono";

import { orgChartCore, type OrgChartCoreResult } from "./org-chart.js";

/** Narrowest shape this route needs out of `SdkSessionsStore` — mirrors the
 *  minimal-injection convention `org-threads-composite.ts`'s
 *  `TaskTitleLookup` established for this same directory. */
export interface TaskDomainLookup {
  list(): Array<{ state?: string; domain?: string; claimToken?: string }>;
}

export interface DomainsRouteDeps {
  leadsRoot: string;
  store: TaskDomainLookup;
  /** Test seam — defaults to the real `orgChartCore` (leadwright.json). */
  orgChartFn?: (deps: { leadsRoot: string }) => OrgChartCoreResult;
}

export type DomainsCoreResult =
  | { status: 200; body: { domains: string[]; unclaimedCounts: Record<string, number> } }
  | { status: 403 | 404 | 500 | 502; body: { error: string; detail?: string } };

export function domainsCore(deps: DomainsRouteDeps): DomainsCoreResult {
  const orgChartFn = deps.orgChartFn ?? orgChartCore;
  const chart = orgChartFn({ leadsRoot: deps.leadsRoot });
  if (chart.status !== 200) return chart;

  const domains = new Set<string>();
  for (const lead of Object.values(chart.body.leads)) {
    if (lead.domain) domains.add(lead.domain);
  }

  const unclaimedCounts: Record<string, number> = {};
  for (const task of deps.store.list()) {
    if (!task.domain) continue;
    domains.add(task.domain);
    if (task.state === "draft" && !task.claimToken) {
      unclaimedCounts[task.domain] = (unclaimedCounts[task.domain] ?? 0) + 1;
    }
  }

  return { status: 200, body: { domains: [...domains].sort(), unclaimedCounts } };
}

export function registerDomainsRoute(app: Hono, deps: DomainsRouteDeps): void {
  app.get("/api/external/org/domains", async (c) => {
    const result = domainsCore(deps);
    return c.json(result.body, result.status);
  });
}
