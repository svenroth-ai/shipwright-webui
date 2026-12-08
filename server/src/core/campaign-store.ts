/*
 * campaign-store.ts — read-only reader for Shipwright iterate campaigns under
 * `<project>/.shipwright/planning/iterate/campaigns/<slug>/`.
 *
 * Producer/consumer boundary (see iterate spec "Affected Boundaries"):
 *   - `campaign.md`  — `campaign_init.py init_campaign` (parsed by
 *      `campaign-parse.ts`: frontmatter + `## Intent` + `## Sub-Iterates` table).
 *   - `status.json`  — `campaign_init.py` + `campaign_progress.py
 *      cmd_update_status`: `{ branch_strategy, sub_iterates:[{id, slug,
 *      status, commit, branch, …}] }`.
 *
 * A running campaign has a SECOND copy in `.worktrees/campaign-<slug>/`; the two
 * are merged by `campaign-worktree-merge.ts`.
 *
 * Resolution contract:
 *   - `status.json` is authoritative for per-step status / commit / branch.
 *   - `campaign.md` table provides ordering + titles (status.json has no title).
 *   - status.json absent → status derived from the campaign.md table column.
 *   - Every campaign dir is parsed under its own try/catch: a malformed or
 *     half-written file (the 3 s poll WILL race a Python write) is tolerated —
 *     a bad `status.json` falls back to the table; a dir with nothing parseable
 *     is skipped (warn-logged). One bad campaign never hides the others.
 *
 * No cache: a single active project polled at 3 s reads a handful of tiny files.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import {
  parseFrontmatter,
  parseIntent,
  parseSubIteratesTable,
} from "./campaign-parse.js";
import { deriveSpecMeta } from "./campaign-spec-meta.js";
import { listWorktreeCampaignDirs, mergeCampaignViews } from "./campaign-worktree-merge.js";
import { readStatusJsonRead, pickLifecycle, resolveDependsOn } from "./campaign-status-json.js";
import type {
  CampaignLifecycleStatus,
  StatusSubIterate,
} from "./campaign-status-json.js";
import type {
  Campaign,
  CampaignProvenance,
  CampaignStep,
  CampaignStepStatus,
} from "./campaign-types.js";

// The shapes live in `campaign-types.ts` (split at the 300-LOC rule); re-exported
// so every existing consumer's import site keeps working unchanged.
export type {
  Campaign,
  CampaignProvenance,
  CampaignStep,
  CampaignStepStatus,
} from "./campaign-types.js";

const VALID_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "in_progress",
  "complete",
  "failed",
  "escalated",
]);

/** The loop's `merged` is a delivered unit: normalised to `complete`, never passed on. */
function asStepStatus(raw: unknown): CampaignStepStatus | null {
  if (raw === "merged") return "complete";
  return typeof raw === "string" && VALID_STATUSES.has(raw) ? (raw as CampaignStepStatus) : null;
}

interface StepBase {
  id: string;
  slug: string;
  title: string;
  tableStatus: string;
  tableDependsOn: string[];
}

/** Build a single Campaign from its dir, or null when nothing parseable. */
function buildCampaign(
  campaignDir: string,
  slug: string,
  projectRoot: string,
): Campaign | null {
  const mdPath = path.join(campaignDir, "campaign.md");
  let md = "";
  // A campaign.md that is THERE and unreadable is a fault; one that is simply
  // absent is not. The two used to be one empty string.
  let mdUnreadable = false;
  if (existsSync(mdPath)) {
    try {
      md = readFileSync(mdPath, "utf-8");
    } catch {
      md = "";
      mdUnreadable = true;
    }
  }
  const statusRead = readStatusJsonRead(campaignDir);
  const status = statusRead.state === "ok" ? statusRead.json : null;

  // Neither source present → not a campaign (empty/garbage dir) → skip.
  // Unchanged on purpose: a dir with NOTHING usable already resolves to a
  // typed `unavailable` downstream (no record found), which is honest. The
  // degradation this iterate fixes is the one that produces a campaign object.
  if (!md && !status) return null;

  const fm = parseFrontmatter(md);
  const tableRows = parseSubIteratesTable(md);

  const statusById = new Map<string, StatusSubIterate>();
  const statusSubs: StatusSubIterate[] = Array.isArray(status?.sub_iterates)
    ? (status!.sub_iterates as StatusSubIterate[])
    : [];
  for (const si of statusSubs) {
    if (si && typeof si.id === "string") statusById.set(si.id, si);
  }

  // Membership + order: the campaign.md table when present, else status.json.
  const bases: StepBase[] =
    tableRows.length > 0
      ? tableRows.map((r) => ({
          id: r.id,
          slug: r.slug,
          title: r.title,
          tableStatus: r.status,
          tableDependsOn: r.dependsOn,
        }))
      : statusSubs
          .filter((si) => si && typeof si.id === "string")
          .map((si) => ({
            id: si.id as string,
            slug: typeof si.slug === "string" ? si.slug : "",
            title: typeof si.slug === "string" ? si.slug : (si.id as string),
            tableStatus: "",
            tableDependsOn: [],
          }));

  const steps: CampaignStep[] = bases.map((b) => {
    const sj = statusById.get(b.id);
    const stepSlug =
      b.slug || (sj && typeof sj.slug === "string" ? sj.slug : "");
    // status.json wins; else the table column; else pending. The SOURCE is
    // recorded alongside the value — a status is a claim, and this is its basis.
    const fromJson = asStepStatus(sj?.status);
    const fromTable = asStepStatus(b.tableStatus);
    // `merged` in EITHER source is proof of delivery and outranks the other.
    const delivered = sj?.status === "merged" || b.tableStatus === "merged";
    const resolvedStatus = delivered ? "complete" : (fromJson ?? fromTable ?? "pending");
    const statusSource: CampaignStep["statusSource"] = fromJson
      ? "status_json"
      : fromTable
        ? "campaign_md"
        // Neither source named this unit: `pending` is this reader's default,
        // not anybody's record of the unit.
        : "default";
    const specMeta = deriveSpecMeta(projectRoot, campaignDir, b.id, stepSlug);
    return {
      id: b.id,
      slug: stepSlug,
      title: b.title || stepSlug || b.id,
      status: resolvedStatus,
      statusSource,
      ...(delivered ? { delivered } : {}),
      specPath: specMeta.specPath,
      planFirst: specMeta.planFirst,
      dependsOn: resolveDependsOn(sj, b.tableDependsOn),
      commit: sj && typeof sj.commit === "string" ? sj.commit : null,
      branch: sj && typeof sj.branch === "string" ? sj.branch : null,
    };
  });

  const done = steps.filter((s) => s.status === "complete").length;
  const nextStep = steps.find((s) => s.status !== "complete") ?? null;

  // Where the STATUS claims came from. `status.json` only counts when it
  // actually supplied a usable status for at least one step — a file that
  // parsed but lists nobody has told us nothing about these units.
  const anyFromStatusJson = bases.some((b) => {
    return asStepStatus(statusById.get(b.id)?.status) !== null;
  });
  const provenance: CampaignProvenance = {
    statusSource: anyFromStatusJson
      ? "status_json"
      : steps.length > 0
        ? "campaign_md"
        : "none",
    // Only a source that EXISTED and failed. An absent status.json is an
    // ordinary legacy campaign, not a degradation.
    degraded: statusRead.state === "unreadable" || mdUnreadable,
    statusJsonState: statusRead.state,
    campaignMdUnreadable: mdUnreadable,
  };

  const branchStrategy =
    fm.branch_strategy ||
    (typeof status?.branch_strategy === "string"
      ? (status.branch_strategy as string)
      : "") ||
    null;
  const expandsTriage = fm.expandsTriage || fm.expands_triage || null;

  return {
    slug,
    intent: parseIntent(md),
    branchStrategy,
    expandsTriage,
    status: pickLifecycle(status, fm),
    provenance,
    steps,
    done,
    total: steps.length,
    nextPending: nextStep
      ? { id: nextStep.id, specPath: nextStep.specPath }
      : null,
  };
}

/** `buildCampaign` with per-campaign isolation (external review HIGH #2): one bad
 *  dir must never hide the rest or 500 the route. */
function buildSafely(campaignDir: string, slug: string, projectRoot: string): Campaign | null {
  try {
    return buildCampaign(campaignDir, slug, projectRoot);
  } catch (err) {
    console.warn(
      JSON.stringify({
        level: "warn",
        message: "campaign read failed",
        slug,
        error: String(err).slice(0, 200),
      }),
    );
    return null;
  }
}

function listDirNames(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * Read every campaign under `campaignsDir` plus every campaign worktree of the
 * project. `projectRoot` (realpath-resolved) is used to derive
 * project-root-relative spec paths. Sorted by slug descending (date-prefixed
 * slugs → newest first; assumes a sortable prefix).
 */
export function readCampaigns(
  campaignsDir: string,
  projectRoot: string,
): Campaign[] {
  const bySlug = new Map<string, Campaign>();
  for (const slug of listDirNames(campaignsDir)) {
    const c = buildSafely(path.join(campaignsDir, slug), slug, projectRoot);
    if (c) bySlug.set(slug, c);
  }
  for (const { slug, dir } of listWorktreeCampaignDirs(projectRoot)) {
    const copy = buildSafely(dir, slug, projectRoot);
    if (copy) bySlug.set(slug, mergeCampaignViews(bySlug.get(slug) ?? null, copy));
  }
  return [...bySlug.values()].sort((a, b) => (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0));
}
