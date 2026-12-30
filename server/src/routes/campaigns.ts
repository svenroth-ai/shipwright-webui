/*
 * campaigns.ts — webui Campaigns routes (FR-01.31 / FR-01.33).
 *
 *   GET  /api/campaigns/:projectId          — read-only resolved view of every
 *                                             campaign under the project.
 *   POST /api/campaigns/:projectId/:slug/start — set a campaign's lifecycle
 *                                             status to `active` (the Triage
 *                                             "Start Campaign" action). This is
 *                                             the ONLY WebUI write to campaign
 *                                             state — a narrow, lock-protected,
 *                                             operator-initiated relaxation of
 *                                             the read-only rule (see ADR /
 *                                             core/campaign-write.ts).
 *
 * Status mapping (both routes share the getProjectById + realpath guard from
 * triage.ts / ADR-101): unknown/synth project → 404; traversal → 403; missing
 * campaign dir → 404. Start adds: `complete → 409` (no revert), lock ELOCKED →
 * 503, no writable status target → 422.
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { Hono } from "hono";
import type { Context } from "hono";

import { resolveCampaignsDir, isWithin } from "../core/campaign-paths.js";
import { readCampaigns, type Campaign } from "../core/campaign-store.js";
import { readCampaignEvents, applyEventsProjection } from "../core/campaign-events.js";
import { readLoopRunState, type LoopRunState } from "../core/campaign-loop-state.js";
import {
  readStatusJson,
  pickLifecycle,
  type CampaignLifecycleStatus,
} from "../core/campaign-status-json.js";
import { parseFrontmatter } from "../core/campaign-parse.js";
import { setCampaignStatus, CampaignWriteError } from "../core/campaign-write.js";
import {
  isElockedError,
  isValidCampaignSlug,
  lockUnavailable,
  releaseQuietly,
} from "../core/campaign-route-helpers.js";
import { applyLoopOverlay } from "../core/campaign-loop-overlay.js";
import { isSwProject, readSwSnapshot, swCampaigns, type SwProject } from "../core/sw-board.js";
import { getSharedSwStatusReader, type SwStatusReader } from "../core/sw-status-reader.js";
import { swCampaignRuns } from "../core/sw-campaign.js";
import { createCampaignReadinessRoutes } from "./campaigns-readiness.js";
import {
  getDefaultDismissedStore,
  type DismissedCampaignsApi,
} from "../core/dismissed-campaigns-store.js";

export interface CampaignProjectMeta {
  id: string;
  path: string;
  synthesized?: boolean;
  settings?: SwProject["settings"];
}

export interface CampaignRoutesDeps {
  /** Per-id project lookup. Synthesized rows are treated as 404 by callers. */
  getProjectById: (id: string) => CampaignProjectMeta | undefined;
  /**
   * Cross-process file lock for a campaign dir (collision-safe `.weblock`).
   * Generic web-lock — `createTriageLock()` in production, in-process mutex in
   * tests. Held across the read-modify-write of the lifecycle status.
   */
  lock: (path: string) => Promise<() => Promise<void>>;
  /**
   * Webui-owned board-dismiss store. Omitted in production (resolves the
   * `getDefaultDismissedStore()` singleton from the registry dir, so `index.ts`
   * — a grandfathered bloat-baseline file — needs no wiring change); injected in
   * tests with a temp-file-backed store or an ELOCKED-throwing fake.
   */
  dismissedStore?: DismissedCampaignsApi;
  swReader?: SwStatusReader;
}

/** Current lifecycle status, read with the same precedence as pickLifecycle. */
function readCurrentStatus(campaignDir: string): CampaignLifecycleStatus | null {
  const sj = readStatusJson(campaignDir);
  let fm: Record<string, string> = {};
  const mdPath = path.join(campaignDir, "campaign.md");
  if (existsSync(mdPath)) {
    try {
      fm = parseFrontmatter(readFileSync(mdPath, "utf-8"));
    } catch {
      fm = {};
    }
  }
  return pickLifecycle(sj, fm);
}

export function createCampaignsRoutes(deps: CampaignRoutesDeps): Hono {
  const app = new Hono();
  // On-demand readiness verdict for the DAG view (its own file: 300-LOC rule).
  app.route("/", createCampaignReadinessRoutes({ getProjectById: deps.getProjectById }));
  // Lazy default keeps index.ts (grandfathered bloat baseline) untouched.
  const dismissedStore: DismissedCampaignsApi =
    deps.dismissedStore ?? getDefaultDismissedStore();

  function annotateDismissed(projectId: string, campaigns: Campaign[]): Campaign[] {
    const dismissedSlugs = dismissedStore.listDismissed(projectId);
    for (const camp of campaigns) {
      camp.dismissed = dismissedSlugs.has(camp.slug);
    }
    return campaigns;
  }

  app.get("/api/campaigns/:projectId", async (c) => {
    const projectId = c.req.param("projectId");
    const project = deps.getProjectById(projectId);
    if (!project || project.synthesized) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    // A 2.0 project's campaigns come from its status export, never from files.
    if (isSwProject(project)) {
      let campaigns: Campaign[] = [];
      try {
        const snapshot = readSwSnapshot(project, deps.swReader ?? getSharedSwStatusReader());
        campaigns = swCampaigns(snapshot, projectId, await swCampaignRuns(projectId));
      } catch (err) {
        console.warn(JSON.stringify({ level: "warn", message: "2.0 campaigns not shown", projectId, error: String(err).slice(0, 200) }));
      }
      return c.json({ campaigns: annotateDismissed(projectId, campaigns) });
    }
    const pathRes = resolveCampaignsDir({
      path: project.path,
      synthesized: project.synthesized,
    });
    if (!pathRes.ok) {
      if (pathRes.error.reason === "path_traversal") {
        return c.json({ error: "path_traversal_rejected", projectId }, 403);
      }
      return c.json({ error: "project_path_invalid", projectId }, 404);
    }
    let campaigns: Campaign[];
    try {
      campaigns = readCampaigns(pathRes.absolute, pathRes.projectRoot);
    } catch (err) {
      console.warn(
        JSON.stringify({
          level: "warn",
          message: "campaigns read failed",
          projectId,
          error: String(err).slice(0, 200),
        }),
      );
      campaigns = [];
    }
    // Tracked-events projection (FR-01.31): overlay event-confirmed completions
    // onto the dir-sourced campaigns (corrects a stale status.json) AND
    // synthesize campaigns whose planning dir is gitignored/absent on this clone
    // (events.jsonl is the durable record), so the deployed board still surfaces
    // progress. Tolerant — readCampaignEvents never throws, but the guard keeps
    // a projection edge from ever 500-ing the route.
    try {
      campaigns = applyEventsProjection(
        campaigns,
        readCampaignEvents(pathRes.projectRoot),
      );
    } catch (err) {
      console.warn(
        JSON.stringify({
          level: "warn",
          message: "campaign events projection failed",
          projectId,
          error: String(err).slice(0, 200),
        }),
      );
    }
    // Live-run annotation from loop_state.json, read ONCE so the per-step
    // overlay and the attached-run guard share a consistent snapshot. Tolerant —
    // readLoopRunState never throws, but the guard keeps a torn read from ever
    // 500-ing the route.
    let loop: LoopRunState;
    try {
      loop = readLoopRunState(pathRes.projectRoot, Date.now());
    } catch {
      loop = { attachedSlugs: new Set(), runningStepIdsBySlug: new Map(), heldBySlug: new Map(), awaitingMergeBySlug: new Map() };
    }
    applyLoopOverlay(campaigns, loop);
    // Board-dismiss annotation (iterate-2026-06-12): a webui-owned operator
    // quittance, NOT a producer status. Annotate (don't filter) so the client's
    // reversible "show dismissed / restore" UX works off one GET. Lock-free
    // tolerant read; applies uniformly to dir-sourced and derivedFromEvents
    // campaigns. Optional field → deploy-skew safe (older client ignores it).
    return c.json({ campaigns: annotateDismissed(projectId, campaigns) });
  });

  // POST /api/campaigns/:projectId/:slug/start — draft → active.
  app.post("/api/campaigns/:projectId/:slug/start", async (c) => {
    const projectId = c.req.param("projectId");
    const slug = c.req.param("slug");
    const project = deps.getProjectById(projectId);
    if (!project || project.synthesized) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    // A 2.0 project may still hold 1.0 campaign folders; nothing writes to them.
    if (isSwProject(project)) return c.json({ error: "shipwright_2_project", projectId }, 409);
    const pathRes = resolveCampaignsDir({
      path: project.path,
      synthesized: project.synthesized,
    });
    if (!pathRes.ok) {
      if (pathRes.error.reason === "path_traversal") {
        return c.json({ error: "path_traversal_rejected", projectId }, 403);
      }
      return c.json({ error: "project_path_invalid", projectId }, 404);
    }

    // Resolve + guard the campaign dir within the campaigns dir. realpath of a
    // missing path throws ENOENT → 404 (not 500).
    let campaignDir: string;
    try {
      campaignDir = realpathSync(path.join(pathRes.absolute, slug));
    } catch {
      return c.json({ error: "campaign_not_found", projectId, slug }, 404);
    }
    if (!isWithin(pathRes.absolute, campaignDir)) {
      return c.json({ error: "path_traversal_rejected", projectId, slug }, 403);
    }
    try {
      if (!statSync(campaignDir).isDirectory()) {
        return c.json({ error: "campaign_not_found", projectId, slug }, 404);
      }
    } catch {
      return c.json({ error: "campaign_not_found", projectId, slug }, 404);
    }

    let release: () => Promise<void>;
    try {
      release = await deps.lock(campaignDir);
    } catch (err) {
      if (isElockedError(err)) return lockUnavailable(c);
      throw err;
    }
    try {
      // Lifecycle guard INSIDE the lock (authoritative): never revert a
      // completed campaign — re-read under the lock so a producer flipping the
      // campaign to `complete` between request arrival and here can't be
      // overwritten back to `active`. draft / active / legacy-null → proceed
      // (active is idempotent).
      if (readCurrentStatus(campaignDir) === "complete") {
        return c.json({ error: "campaign_already_complete", projectId, slug }, 409);
      }
      setCampaignStatus(campaignDir, "active");
    } catch (err) {
      if (err instanceof CampaignWriteError) {
        return c.json(
          { error: err.code, message: err.message },
          err.code === "no_writable_status_target" ? 422 : 500,
        );
      }
      throw err;
    } finally {
      await releaseQuietly(release);
    }
    return c.json({ slug, status: "active" });
  });

  // POST .../:slug/dismiss | .../:slug/restore — webui-owned board quittance.
  // No campaign-dir realpath guard: dismiss/restore key off (projectId, slug) in
  // the registry-dir state file, never the campaign dir — which is ABSENT for a
  // derivedFromEvents ghost (the whole point). Idempotent; ELOCKED → 503.
  const runDismiss = async (
    c: Context,
    projectId: string,
    slug: string,
    action: "dismiss" | "restore",
  ) => {
    const project = deps.getProjectById(projectId);
    if (!project || project.synthesized) {
      return c.json({ error: "project_not_found", projectId }, 404);
    }
    if (!isValidCampaignSlug(slug)) {
      return c.json({ error: "invalid_slug", projectId, slug }, 400);
    }
    try {
      if (action === "dismiss") await dismissedStore.dismiss(projectId, slug);
      else await dismissedStore.restore(projectId, slug);
    } catch (err) {
      if (isElockedError(err)) return lockUnavailable(c);
      throw err;
    }
    return c.json({ slug, dismissed: action === "dismiss" });
  };
  app.post("/api/campaigns/:projectId/:slug/dismiss", (c) =>
    runDismiss(c, c.req.param("projectId"), c.req.param("slug"), "dismiss"),
  );
  app.post("/api/campaigns/:projectId/:slug/restore", (c) =>
    runDismiss(c, c.req.param("projectId"), c.req.param("slug"), "restore"),
  );

  return app;
}
