/**
 * Spec 124c - compact density pads the ROW, not its stretched title link (FR-01.38, mobile-app-polish unit 5).
 * data-nav-item moved onto the title link; the density rule must still land on the card and the list row.
 *
 * @covers FR-01.38
 */
import { test, expect } from "@playwright/test";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject, type SeededProject, type SeededTask } from "../helpers/fixtures";

let project: SeededProject;
let task: SeededTask;

test.describe("compact density rows", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: "reduce" } });
  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "Spec 124c harbour", adopted: true, files: { "shipwright_events.jsonl": "\n" } });
    task = await seedTask(request, { title: "Spec 124c task", projectId: project.projectId, cwd: project.path });
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    await cleanupProject(request, project);
  });

  const padding = (loc: ReturnType<import("@playwright/test").Page["getByTestId"]>) =>
    loc.evaluate((e) => ({ top: getComputedStyle(e).paddingTop, bottom: getComputedStyle(e).paddingBottom }));

  test("a board card gets the compact row padding and its title link gets none", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.querySelector("[data-density]")!.setAttribute("data-density", "compact"));
    const card = page.getByTestId(`task-card-${task.taskId}`);
    await expect(card).toBeVisible({ timeout: 20_000 });
    const link = page.getByTestId(`task-card-link-${task.taskId}`);
    const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const want = `${0.3 * rem}px`;
    expect(await padding(card)).toEqual({ top: want, bottom: want });
    expect(await padding(link)).toEqual({ top: "0px", bottom: "0px" });
  });

  test("a list row's cells get the compact padding and the title link gets none", async ({ page }) => {
    await page.goto("/?view=list");
    await page.evaluate(() => document.querySelector("[data-density]")!.setAttribute("data-density", "compact"));
    const link = page.getByTestId(`task-list-link-${task.taskId}`);
    await expect(link).toBeVisible({ timeout: 20_000 });
    const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const want = `${0.3 * rem}px`;
    expect(await padding(page.getByTestId(`task-list-cell-${task.taskId}-title`))).toEqual({ top: want, bottom: want });
    expect(await padding(link)).toEqual({ top: "0px", bottom: "0px" });
  });
});
