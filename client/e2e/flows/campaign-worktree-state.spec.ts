import path from "node:path";
import { test, expect } from "@playwright/test";

import { seedCampaign, seedEventsJsonl } from "../helpers/campaign-fixture";
import { openCampaign } from "../helpers/lane-strip";
import { cleanupProject, seedProject, setActiveProject, type SeededProject } from "../helpers/fixtures";

/**
 * Campaigns lane — a running campaign is read from the main checkout AND its
 * `.worktrees/campaign-<slug>/` copy, and finished campaigns leave by themselves
 * (iterate-2026-12-08-campaign-board-state, FR-01.33).
 */

const RUNNING = "running-campaign";
const FINISHED = "finished-in-worktree";
const FRESH = "recent-events-only";
const QUIET = "quiet-events-only";

test.describe("Campaigns lane — campaign worktree state", () => {
  let project: SeededProject;

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "campaign-worktree-state" });
    const wt = (slug: string) => path.join(project.path, ".worktrees", `campaign-${slug}`);

    seedCampaign(project.path, { slug: RUNNING, status: "active", total: 2, done: 1 });
    // The worktree copy knows a third unit and lags on the first.
    seedCampaign(wt(RUNNING), { slug: RUNNING, status: "active", total: 3, done: 0 });
    seedCampaign(wt(FINISHED), { slug: FINISHED, status: "complete", total: 2, done: 2 });

    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    seedEventsJsonl(project.path, [
      { campaign: FRESH, sub_iterate_id: "C1", ts: daysAgo(1) },
      { campaign: QUIET, sub_iterate_id: "C1", ts: daysAgo(5) },
      { campaign: FINISHED, sub_iterate_id: "S1", ts: daysAgo(1) },
    ]);
    await setActiveProject(page, project.projectId);
  });

  test.afterEach(async ({ request }) => {
    await cleanupProject(request, project);
  });

  // @covers FR-01.33
  test("shows the running and the recent campaign, hides the finished and the quiet one", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId(`campaign-strip-${RUNNING}-toggle`)).toContainText("1 of 3");
    await expect(page.getByTestId(`campaign-strip-${FRESH}`)).toBeVisible();
    await expect(page.getByTestId(`campaign-strip-${FRESH}`)).not.toContainText(/complete/i);
    await expect(page.getByTestId(`campaign-strip-${FINISHED}`)).toHaveCount(0);
    await expect(page.getByTestId(`campaign-strip-${QUIET}`)).toHaveCount(0);

    await openCampaign(page, RUNNING);
    await expect(page.getByTestId("campaign-step-S1")).toHaveAttribute("data-step-status", "complete");
    await expect(page.getByTestId("campaign-step-S3")).toHaveAttribute("data-step-status", "pending");
  });
});
