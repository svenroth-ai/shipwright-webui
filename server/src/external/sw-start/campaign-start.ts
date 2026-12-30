/*
 * campaign-start.ts — POST /api/external/projects/:id/sw-campaigns/:campaignId/start,
 * "Start campaign" of a Shipwright 2.0 project. The status is read now, not from
 * the snapshot: the campaign must still have the members that were shown and no
 * run of its own. After the start it is read again, so the answer follows what
 * `sw` then reports.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Hono, MiddlewareHandler } from "hono";

import { getConfig } from "../../config.js";
import { hasSwEntry } from "../../core/shipwright-version.js";
import { isSwProject, SW_MISSING_REASON } from "../../core/sw-board.js";
import { runSwCampaign, SW_CAMPAIGN_ID_RE, swCampaignStartRefusal, swDefaultClient } from "../../core/sw-campaign.js";
import { getSharedSwStatusReader, type SwStatusReader, type SwStatusRefresher } from "../../core/sw-status-reader.js";
import type { SwStartDeps } from "../../core/sw-start.js";
import { readGlobalSettings } from "../../core/settings-reader.js";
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

const savedSettings = (): Promise<GlobalSettings> =>
  readGlobalSettings(path.join(getConfig().registryDir, "settings.json"), {
    readFile: (file, encoding) => readFile(file, encoding as BufferEncoding),
    existsSync,
  });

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
    try {
      const reader = deps.campaigns ?? getSharedSwStatusReader();
      await reader.refresh(project.path);
      const { status, error: unread } = reader.read(project.path);
      if (unread || !status) return c.json({ error: `Shipwright 2.0 status could not be read: ${unread ?? "no answer"}` }, 409);
      const campaign = status.campaigns?.find((one) => one.id === campaignId);
      if (!campaign || !sameMembers(body?.members, campaign.changes.map((m) => m.id))) {
        return c.json({ error: SW_CAMPAIGN_CHANGED }, 409);
      }
      const refused = swCampaignStartRefusal(campaign);
      if (refused) return c.json({ error: refused }, 409);

      const data = deps.dataDir ?? getConfig().registryDir;
      const settings = await (deps.settings ?? savedSettings)();
      const runs = path.join(data, "sw-campaign-runs", path.basename(project.id), campaignId);
      const { error } = await runSwCampaign(project.path, runs, campaignId, swDefaultClient(settings), deps);
      await reader.refresh(project.path);
      return error ? c.json({ error }, 409) : c.json({ campaignId });
    } finally {
      running.delete(key);
    }
  });
}
