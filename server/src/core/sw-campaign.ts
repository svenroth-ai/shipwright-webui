/*
 * sw-campaign.ts — "Start campaign" of a Shipwright 2.0 project: whether a run
 * may be started for a campaign as the status export shows it, and the one
 * `sw campaign` run, detached through core/sw-runner.ts. `sw` owns everything
 * that run starts, and refuses a second driver itself.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { getConfig } from "../config.js";
import { readGlobalSettings } from "./settings-reader.js";
import { swNewestRun, swRunOutcome } from "./sw-last-run.js";
import { createSwStartRun, type SwStartRun } from "./sw-runner.js";
import type { SwCampaign, SwCampaignMember } from "./sw-status-types.js";
import type { GlobalSettings } from "../types/settings.js";

export const SW_CAMPAIGN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export type SwClient = "claude" | "codex";

export const swCampaignUnknown = (id: string, client: SwClient): string =>
  `Shipwright 2.0 cannot tell here whether a run is working on this campaign. To run it, use this in the project folder: python -m sw campaign ${id} --client ${client}`;

const delivered = (campaign: SwCampaign): boolean =>
  campaign.changes.length > 0 && campaign.changes.every((m) => m.state === "delivered");

/** The members a new driver would take (core `drive_campaign`): no stop, and ready or with a worktree. */
function takeable(campaign: SwCampaign): SwCampaignMember[] {
  const done = new Set(campaign.changes.filter((m) => m.state === "delivered").map((m) => m.id));
  return campaign.changes.filter(
    (m) =>
      !m.stop &&
      (m.state === "can start now" ||
        // `reason` on a member without a stop: a bare branch, which the driver does not pick up.
        (m.state === "under way" && !m.reason && m.depends_on.every((id) => done.has(id)))),
  );
}

/** What each undelivered member stands on or waits for, as its row says it. */
function held(campaign: SwCampaign): string {
  return campaign.changes
    .filter((m) => m.state !== "delivered")
    .map((m) => {
      const why = m.stop || m.reason;
      return why ? `${m.id}: ${why}` : `${m.id} waits for ${(m.missing_predecessors?.length ? m.missing_predecessors : m.depends_on).join(", ")}`;
    })
    .join("\n");
}

/** Why no run is started for this campaign; null when one may be. */
export function swCampaignStartRefusal(campaign: SwCampaign, client: SwClient): string | null {
  if (campaign.reason) return campaign.reason;
  if (campaign.changes.length === 0) return "This campaign has no changes.";
  if (delivered(campaign)) return "This campaign is already complete.";
  if (campaign.run_active === true) return `Campaign ${campaign.id} is already running`;
  // null or absent: liveness is unknown, and it is not guessed.
  if (campaign.run_active !== false) return swCampaignUnknown(campaign.id, client);
  return takeable(campaign).length > 0 ? null : held(campaign);
}

/** What the campaign view shows of the run; an export without the field (an older core) shows nothing. */
export function swCampaignRun(
  campaign: SwCampaign,
  client: SwClient,
  lastFailure: () => string | null = () => null,
): { attachedRun?: true; swStartable?: true; swClient?: SwClient; swNote?: string } {
  if (delivered(campaign)) return {};
  if (campaign.run_active === true) return { attachedRun: true };
  if (campaign.run_active === null) return { swNote: swCampaignUnknown(campaign.id, client) };
  if (campaign.run_active !== false) return {};
  const failed = lastFailure();
  return {
    ...(swCampaignStartRefusal(campaign, client) === null ? { swStartable: true as const, swClient: client } : {}),
    ...(failed ? { swNote: failed } : {}),
  };
}

/** The runs of one campaign, below the server's data folder; `campaignId` matches SW_CAMPAIGN_ID_RE. */
export function swCampaignRunFolder(dataDir: string, projectId: string, campaignId: string): string {
  return path.join(dataDir, "sw-campaign-runs", path.basename(projectId), campaignId);
}

/** Why the newest run started here failed; null while it works, after an orderly end or before the first. */
export function swCampaignRunFailure(runs: string): string | null {
  const newest = swNewestRun(runs);
  const outcome = newest ? swRunOutcome(path.join(runs, newest), true) : null;
  return outcome?.error ? `The last run stopped: ${outcome.error}` : null;
}

export const savedSwSettings = (): Promise<GlobalSettings> =>
  readGlobalSettings(path.join(getConfig().registryDir, "settings.json"), {
    readFile: (file, encoding) => readFile(file, encoding as BufferEncoding),
    existsSync,
  });

/** The client the "New change" dialog would start with (GlobalSettings). */
export function swDefaultClient(settings: GlobalSettings): SwClient {
  if (settings.codexAvailability === "claude_only") return "claude";
  if (settings.codexAvailability === "codex_only") return "codex";
  return settings.runtimeDefault === "codex" ? "codex" : "claude";
}

/** What a campaign view needs from this server: the client a run would use, and why the last one failed. */
export async function swCampaignRuns(
  projectId: string,
  dataDir: string = getConfig().registryDir,
): Promise<{ client: SwClient; failure: (campaignId: string) => string | null }> {
  return {
    client: swDefaultClient(await savedSwSettings()),
    failure: (id) => (SW_CAMPAIGN_ID_RE.test(id) ? swCampaignRunFailure(swCampaignRunFolder(dataDir, projectId, id)) : null),
  };
}

/** Starts `sw campaign` in the project's main checkout; resolves with why it did not work. */
export function runSwCampaign(
  projectPath: string,
  runFolder: string,
  campaignId: string,
  client: SwClient,
  deps: { startRun?: SwStartRun; now?: () => number } = {},
): Promise<{ error: string | null }> {
  const stamp = new Date((deps.now ?? Date.now)()).toISOString().replace(/[:.]/g, "-");
  return (deps.startRun ?? createSwStartRun())({
    worktree: projectPath,
    folder: path.join(runFolder, stamp),
    command: process.platform === "win32" ? "python" : "python3",
    args: ["-m", "sw", "campaign", campaignId, "--client", client],
  });
}
