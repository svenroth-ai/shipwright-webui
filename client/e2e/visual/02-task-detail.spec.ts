/*
 * Visual baselines — TaskDetail (Mission pane + Files & Terminal). A00, AC1 + AC4.
 *
 * A18 rebuilds the Files & Terminal shell into three cards around a REAL xterm.
 * That restyle must not be able to silently wreck the surrounding chrome — but
 * the pty ITSELF is not deterministic (prompt, cwd, cursor, shell banner), so the
 * canvas is MASKED rather than captured.
 *
 * Masking is the honest move. The alternative — loosening maxDiffPixelRatio until
 * a live terminal "passes" — would blind the gate to every other pixel on the page
 * at the same time, which is how a visual gate becomes theatre.
 */

import { test, expect } from "@playwright/test";
import {
  cleanupProject,
  cleanupTask,
  seedProject,
  seedTask,
  setActiveProject,
  type SeededProject,
} from "../helpers/fixtures";
import { apiUrl } from "../helpers/env";
import { freezeClock, nonDeterministicRegions, projectTaskDetailState, settle } from "./stabilize";

test.describe("visual: task detail", () => {
  let project: SeededProject;
  let taskId: string;

  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "Atlas", dirName: "sw-visual-atlas" });
    const task = await seedTask(request, {
      title: "Survey the hull",
      projectId: project.projectId,
    });
    taskId = task.taskId;

    const created = await request
      .get(apiUrl(`/api/external/tasks/${taskId}`))
      .then((r) => r.json() as Promise<{ task: { createdAt: string } }>);
    await freezeClock(page, created.task.createdAt);
    await setActiveProject(page, project.projectId);
  });

  test.afterEach(async ({ request }) => {
    await cleanupTask(request, taskId);
    await cleanupProject(request, project);
  });

  // Mission is NON-default (default = Files & Terminal), so the baseline clicks in
  // first. A13 restyles this into the three equal-height glass-card shell (scrim
  // removed) with the Board-crumb top row + segmented tab row + Ship's Log button,
  // so this baseline MOVES. It captures the DONE state, artifact CLOSED (a seeded
  // task joins to no run → the honest "No run data yet", never a false ALL CLEAR).
  // The artifact-OPEN + rail-COLLAPSED states, the 1440 no-clip and the equal-height
  // invariant are covered by real LAYOUT measurement in
  // flows/A13-mission-shell.spec.ts (more rigorous for those than a pixel diff).
  // @covers FR-01.66
  test("task-detail-mission", async ({ page }) => {
    await page.goto(`/tasks/${taskId}`);
    await expect(page.getByTestId("cta-launch-in-terminal")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("record-rail")).toBeVisible();
    await expect(page.getByTestId("operation-card")).toBeVisible();
    await settle(page);

    await expect(page).toHaveScreenshot("task-detail-mission.png", {
      fullPage: true,
      mask: nonDeterministicRegions(page),
    });
  });

  // A12, AC6 — capture the active task header and the Mission shell. With no
  // run facts the Mission verdict stays neutral rather than faking progress.
  // @covers FR-01.66
  test("task-detail-mission-live", async ({ page }) => {
    await projectTaskDetailState(page, taskId, "active");

    await page.goto(`/tasks/${taskId}`);
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("record-rail")).toBeVisible();
    await expect(page.getByTestId("operation-card")).toBeVisible();
    await settle(page);
    await expect(page.getByTestId("task-state-badge")).toHaveAttribute("data-state", "active");

    await expect(page).toHaveScreenshot("task-detail-mission-live.png", {
      fullPage: true,
      mask: nonDeterministicRegions(page),
    });
  });

  // @covers FR-01.66
  test("task-detail-terminal", async ({ page }) => {
    await page.goto(`/tasks/${taskId}`);

    // Wait for the WS to be attached before capturing: a half-mounted terminal
    // would bake a transient loading state into the baseline, and then every
    // future run would have to reproduce that same race to match it.
    const term = page.getByTestId("embedded-terminal");
    await expect(term).toHaveAttribute("data-ws-ready", "true", { timeout: 20_000 });
    await settle(page);

    await expect(page).toHaveScreenshot("task-detail-terminal.png", {
      fullPage: true,
      mask: nonDeterministicRegions(page),
    });
  });
});
