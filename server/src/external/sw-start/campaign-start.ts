/*
 * campaign-start.ts — POST /api/external/projects/:id/sw-campaigns/:campaignId/start,
 * "Start campaign" of a Shipwright 2.0 project. The campaign is checked against
 * the kept snapshot: it must still have the members that were shown. Nothing of
 * `sw` is waited for: the answer comes once these checks passed, the run folder
 * says it runs, and why it did not start is the campaign's "last run" note.
 * `sw` takes its own lock and refuses a second driver in its words.
 */
import type { Hono, MiddlewareHandler } from "hono";

import { getConfig } from "../../config.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject, SW_MISSING_REASON } from "../../core/sw-board.js";
import {
  runSwCampaign,
  savedSwSettings,
  SW_CAMPAIGN_ID_RE,
  swCampaignLastRun,
  swCampaignRunFolder,
  swCampaignStarting,
  swCampaignStartRefusal,
  swDefaultClient,
} from "../../core/sw-campaign.js";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { swForgetFailure, swRememberFailure } from "../../core/sw-late-failures.js";
import { swNewestRun } from "../../core/sw-last-run.js";
import { SW_RUN_EXIT } from "../../core/sw-runner.js";
import { getSharedSwStatusReader, type SwStatusReader, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import type { SwStartDeps } from "../../core/sw-start.js";
import type { GlobalSettings } from "../../types/settings.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import { swBusyKey } from "./continue-change.js";

export const SW_CAMPAIGN_CHANGED = "This campaign has changed since it was shown. Refresh and try again.";

export interface SwCampaignStartDeps extends SwStartDeps {
  getProjectById?: (id: string) => ExternalRouteProjectView | undefined;
  hasEntry?: (projectPath: string) => boolean;
  dataDir?: string;
  campaigns?: SwStatusReader & SwStatusRefresher;
  settings?: () => Promise<GlobalSettings>;
}

const sameMembers = (shown: unknown, ids: string[]): boolean =>
  Array.isArray(shown) && shown.length === ids.length && ids.every((id) => shown.includes(id));

export function registerSwCampaignStart(app: Hono, guard: MiddlewareHandler, running: Set<string>, deps: SwCampaignStartDeps): void {
  app.post("/api/external/projects/:id/sw-campaigns/:campaignId/start", guard, async (c) => {
    const project = deps.getProjectById?.(c.req.param("id") ?? "");
    const campaignId = c.req.param("campaignId") ?? "";
    if (!project?.path || !isSwProject(project) || !SW_CAMPAIGN_ID_RE.test(campaignId)) {
      return c.json({ error: "Not a campaign of a Shipwright 2.0 project" }, 404);
    }
    if (!(deps.hasEntry ?? hasSwEntry)(project.path)) return c.json({ error: SW_MISSING_REASON }, 409);
    const body = (await c.req.json().catch(() => null)) as { members?: unknown } | null;

    const key = swBusyKey(project.path, `campaign:${campaignId}`);
    if (running.has(key)) return c.json({ error: "This campaign is already being started." }, 409);
    running.add(key);
    let later = false;
    try {
      const reader = deps.campaigns ?? getSharedSwStatusReader();
      const { status, error: unread, readAt } = reader.read(project.path);
      if (!status) return c.json({ error: `Shipwright 2.0 status could not be read: ${unread ?? "no answer yet"}` }, 409);
      const campaign = status.campaigns?.find((one) => one.id === campaignId);
      if (!campaign || !sameMembers(body?.members, campaign.changes.map((m) => m.id))) {
        return c.json({ error: SW_CAMPAIGN_CHANGED }, 409);
      }
      const client = swDefaultClient(await (deps.settings ?? savedSwSettings)());
      const refused = swCampaignStartRefusal(campaign, client);
      if (refused) return c.json({ error: refused }, 409);

      const runs = swCampaignRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, campaignId);
      if (swCampaignStarting(swCampaignLastRun(runs), readAt)) return c.json({ error: `Campaign ${campaignId} is already running` }, 409);
      // Answered at once. The run folder is made before the first wait, so the campaign shows as starting.
      swForgetFailure(runs);
      const path = project.path;
      later = true;
      void runSwCampaign(path, runs, campaignId, client, deps)
        .catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }))
        .then(({ error }) => {
          // A run that ended says why itself; a start that did not get that far is kept beside the runs.
          const newest = swNewestRun(runs);
          if (error && !(newest && existsSync(join(runs, newest, SW_RUN_EXIT)))) swRememberFailure(runs, error);
          void reader.refresh(path).catch(() => {});
        })
        .catch(() => {})
        .finally(() => running.delete(key));
      return c.json({ campaignId });
    } finally {
      if (!later) running.delete(key);
    }
  });
}
