/*
 * campaign-worktree-merge.ts — one campaign, two copies.
 *
 * A running campaign keeps its own copy of `campaign.md` / `status.json` in
 * `.worktrees/campaign-<slug>/`. Units added later exist only THERE, but that
 * copy can also lag the main checkout's (progress written only to main, a
 * finished campaign whose worktree still says `pending`). So neither replaces
 * the other: units are united and progress is never taken back.
 */

import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { isWithin } from "./campaign-paths.js";
import { recomputeProgress } from "./campaign-progress.js";
import { listCampaignWorktrees, resolveCampaignStateRoot } from "./campaign-worktree-root.js";
import type { Campaign, CampaignProvenance, CampaignStep } from "./campaign-types.js";

const SUBDIR = [".shipwright", "planning", "iterate", "campaigns"];

/** `<root>/.shipwright/planning/iterate/campaigns/<slug>`, or null. The campaigns
 *  dir must resolve inside `root`, and the slug dir inside the campaigns dir. */
function containedCampaignDir(root: string, slug: string): string | null {
  const parent = path.join(root, ...SUBDIR);
  try {
    if (!existsSync(path.join(parent, slug))) return null;
    const campaigns = realpathSync(parent);
    const real = realpathSync(path.join(parent, slug));
    const inside = isWithin(realpathSync(root), campaigns) && isWithin(campaigns, real);
    return inside && statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** The campaign folder of every campaign worktree that has one. */
export function listWorktreeCampaignDirs(projectRoot: string): Array<{ slug: string; dir: string }> {
  return listCampaignWorktrees(projectRoot).flatMap(({ slug, root }) => {
    const dir = containedCampaignDir(root, slug);
    return dir ? [{ slug, dir }] : [];
  });
}

/** True when the campaign has a folder in the main checkout or in its worktree. */
export function hasCampaignDir(projectRoot: string, slug: string): boolean {
  if (containedCampaignDir(projectRoot, slug)) return true;
  const wt = resolveCampaignStateRoot(projectRoot, slug);
  return wt.worktree && containedCampaignDir(wt.root, slug) !== null;
}

/** `complete` from either copy wins; otherwise the worktree (where the run
 *  happens) unless it still says `pending`. */
function mergeStep(main: CampaignStep, wt: CampaignStep): CampaignStep {
  const mainWins =
    wt.status !== "complete" &&
    (main.status === "complete" || (wt.status === "pending" && main.status !== "pending"));
  const winner = mainWins ? main : wt;
  return {
    ...wt,
    status: winner.status,
    statusSource: winner.statusSource,
    specPath: main.specPath ?? wt.specPath,
    planFirst: main.planFirst || wt.planFirst,
    commit: winner.commit ?? wt.commit ?? main.commit,
    branch: wt.branch ?? main.branch,
    ...(main.delivered || wt.delivered ? { delivered: true } : {}),
  };
}

function mergeProvenance(a: CampaignProvenance, b: CampaignProvenance): CampaignProvenance {
  const any = <T>(get: (p: CampaignProvenance) => T, v: T) => get(a) === v || get(b) === v;
  return {
    statusSource: any((p) => p.statusSource, "status_json") ? "status_json" : b.statusSource,
    degraded: a.degraded || b.degraded,
    statusJsonState: any((p) => p.statusJsonState, "unreadable")
      ? "unreadable"
      : any((p) => p.statusJsonState, "ok") ? "ok" : "absent",
    campaignMdUnreadable: a.campaignMdUnreadable || b.campaignMdUnreadable,
  };
}

/**
 * Merge the main checkout's view (null when it has none) with the worktree's.
 * Units: worktree order, then main-only ones. Lifecycle: `complete` only when a
 * copy that says so knows every unfinished unit; a campaign that has a worktree
 * has been started, so a leftover `draft` reads `active`.
 */
export function mergeCampaignViews(main: Campaign | null, wt: Campaign): Campaign {
  const mainById = new Map((main?.steps ?? []).map((s) => [s.id, s]));
  const steps = wt.steps.map((s) => {
    const m = mainById.get(s.id);
    return m ? mergeStep(m, s) : s;
  });
  const inWt = new Set(wt.steps.map((s) => s.id));
  steps.push(...(main?.steps ?? []).filter((s) => !inWt.has(s.id)));

  const copies = main ? [main, wt] : [wt];
  const open = steps.filter((s) => s.status !== "complete");
  const finished = copies.some(
    (c) => c.status === "complete" && open.every((o) => c.steps.some((s) => s.id === o.id)),
  );
  const merged: Campaign = {
    ...wt,
    intent: wt.intent || main?.intent || "",
    branchStrategy: wt.branchStrategy ?? main?.branchStrategy ?? null,
    expandsTriage: wt.expandsTriage ?? main?.expandsTriage ?? null,
    status: finished ? "complete" : copies.some((c) => c.status) ? "active" : null,
    provenance: main ? mergeProvenance(main.provenance, wt.provenance) : wt.provenance,
    steps,
  };
  recomputeProgress(merged);
  return merged;
}
