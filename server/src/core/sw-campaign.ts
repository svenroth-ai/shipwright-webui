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
import { swLateNote } from "./sw-late-failures.js";
import { swNewestRun, swRunOutcome, swRunStartedAt } from "./sw-last-run.js";
import { swPython } from "./sw-python.js";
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

/** The newest run this server started for a campaign. */
export interface SwCampaignLastRun {
  startedAt: number;
  /** Null while it has left no exit record; `error` is null after an orderly end. */
  ended: { error: string | null; endedAt: string | null } | null;
}

/** A run started after the status was read, and not ended: the status cannot show it yet. */
export function swCampaignStarting(last: SwCampaignLastRun | null, readAt: string | undefined): boolean {
  return Boolean(last && !last.ended && last.startedAt > Date.parse(readAt ?? ""));
}

/**
 * Why the last run failed, while that still holds: no member's change has moved
 * since it ended.
 */
function lastRunNote(last: SwCampaignLastRun | null, activity: Array<number | undefined>): string | null {
  const { error, endedAt } = last?.ended ?? { error: null, endedAt: null };
  if (!error) return null;
  const ended = Date.parse(endedAt ?? "");
  return activity.some((time) => time !== undefined && time > ended) ? null : `The last run stopped: ${error}`;
}

/** What the campaign view shows of the run; an export without the field (an older core) shows nothing. */
export function swCampaignRun(
  campaign: SwCampaign,
  client: SwClient,
  seen: { last?: SwCampaignLastRun | null; readAt?: string; activity?: Array<number | undefined>; late?: string | null } = {},
): { attachedRun?: true; swStartable?: true; swClient?: SwClient; swNote?: string } {
  const { last = null, readAt, activity = [] } = seen;
  if (delivered(campaign)) return {};
  if (campaign.run_active === true || swCampaignStarting(last, readAt)) return { attachedRun: true };
  if (campaign.run_active === null) return { swNote: swCampaignUnknown(campaign.id, client) };
  if (campaign.run_active !== false) return {};
  const note = seen.late ?? lastRunNote(last, activity);
  return {
    ...(swCampaignStartRefusal(campaign, client) === null ? { swStartable: true as const, swClient: client } : {}),
    ...(note ? { swNote: note } : {}),
  };
}

/** The runs of one campaign, below the server's data folder; `campaignId` matches SW_CAMPAIGN_ID_RE. */
export function swCampaignRunFolder(dataDir: string, projectId: string, campaignId: string): string {
  return path.join(dataDir, "sw-campaign-runs", path.basename(projectId), campaignId);
}

/**
 * The causes in the table `sw campaign` ends with: its rows `id: state | cause`, and before them the header
 * when it is a fault of the campaign (else the header is the plan's file).
 */
function causes(log: string): string {
  const rows: string[] = [];
  for (const line of log.trimEnd().split("\n").reverse()) {
    const row = /^ {2}(\S+: [^|]+?)( \| .*)?$/.exec(line.trimEnd());
    if (!row) {
      if (line.startsWith("Campaign ")) rows.unshift(line.trimEnd());
      break;
    }
    if (row[2]) rows.unshift(`${row[1]}${row[2]}`);
  }
  return rows.join("; ");
}

/** The newest run started here; null before the first. */
export function swCampaignLastRun(runs: string): SwCampaignLastRun | null {
  const newest = swNewestRun(runs);
  return newest ? { startedAt: swRunStartedAt(newest), ended: swRunOutcome(path.join(runs, newest), causes) } : null;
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

/** What a campaign view needs from this server: the client a run would use, and its newest run. */
export async function swCampaignRuns(
  projectId: string,
  dataDir: string = getConfig().registryDir,
): Promise<{ client: SwClient; last: (campaignId: string) => SwCampaignLastRun | null; late: (campaignId: string, activity: Array<number | undefined>) => string | null }> {
  return {
    client: swDefaultClient(await savedSwSettings()),
    late: (id, activity) => (SW_CAMPAIGN_ID_RE.test(id) ? swLateNote(swCampaignRunFolder(dataDir, projectId, id), activity) : null),
    last: (id) => (SW_CAMPAIGN_ID_RE.test(id) ? swCampaignLastRun(swCampaignRunFolder(dataDir, projectId, id)) : null),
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
  const python = swPython.path(projectPath);
  if (!python) return Promise.resolve({ error: swPython.refusal(projectPath) });
  return (deps.startRun ?? createSwStartRun())({
    worktree: projectPath,
    folder: path.join(runFolder, stamp),
    command: python,
    args: ["-m", "sw", "campaign", campaignId, "--client", client],
  });
}
