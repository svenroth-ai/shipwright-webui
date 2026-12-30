/*
 * sw-campaign.ts — "Start campaign" of a Shipwright 2.0 project: whether a run
 * may be started for a campaign as the status export shows it, and the one
 * `sw campaign` run, detached through core/sw-runner.ts. `sw` owns everything
 * that run starts, and refuses a second driver itself.
 */
import path from "node:path";

import { createSwStartRun, type SwStartRun } from "./sw-runner.js";
import type { SwCampaign } from "./sw-status-types.js";
import type { GlobalSettings } from "../types/settings.js";

export const SW_CAMPAIGN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const swCampaignUnknown = (id: string): string =>
  `Shipwright 2.0 cannot tell here whether a run is working on this campaign. Run it again in the project folder with: python -m sw campaign ${id}`;

const delivered = (campaign: SwCampaign): boolean =>
  campaign.changes.length > 0 && campaign.changes.every((m) => m.state === "delivered");

/** Why no run is started for this campaign; null when one may be. */
export function swCampaignStartRefusal(campaign: SwCampaign): string | null {
  if (campaign.reason) return campaign.reason;
  if (campaign.changes.length === 0) return "This campaign has no changes.";
  if (delivered(campaign)) return "This campaign is already complete.";
  if (campaign.run_active === true) return `Campaign ${campaign.id} is already running`;
  // null or absent: liveness is unknown, and it is not guessed.
  return campaign.run_active === false ? null : swCampaignUnknown(campaign.id);
}

/** What the campaign view shows of the run; an export without the field (an older core) shows nothing. */
export function swCampaignRun(campaign: SwCampaign): { attachedRun?: true; swStartable?: true; swNote?: string } {
  if (delivered(campaign)) return {};
  if (campaign.run_active === true) return { attachedRun: true };
  if (campaign.run_active === null) return { swNote: swCampaignUnknown(campaign.id) };
  return swCampaignStartRefusal(campaign) === null ? { swStartable: true } : {};
}

/** The client the "New change" dialog would start with (GlobalSettings). */
export function swDefaultClient(settings: GlobalSettings): "claude" | "codex" {
  if (settings.codexAvailability === "claude_only") return "claude";
  if (settings.codexAvailability === "codex_only") return "codex";
  return settings.runtimeDefault === "codex" ? "codex" : "claude";
}

/** Starts `sw campaign` in the project's main checkout; resolves with why it did not work. */
export function runSwCampaign(
  projectPath: string,
  runFolder: string,
  campaignId: string,
  client: "claude" | "codex",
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
