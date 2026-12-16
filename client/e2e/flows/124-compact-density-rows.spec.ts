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
    task = await seedTask(request, { title: "Spec 124c task", projectId: project.projectId, cwd: project.path, tags: ["alpha", "beta"] });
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

  // The chips and the timestamp carry their own title= hint: they sit above the stretched title link, so the
  // pointer reaches them (and the hint shows) instead of the link's overlay.
  test("a tag chip row sits above the stretched title link, the rest of the card still hits the link", async ({ page }) => {
    await page.goto("/");
    const tags = page.getByTestId(`task-card-tags-${task.taskId}`);
    await expect(tags).toBeVisible({ timeout: 20_000 });
    const hit = (loc: typeof tags, dx: number, dy: number) =>
      loc.evaluate((e, [x, y]) => {
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + x, r.top + y);
        return { inTags: !!top && (top === e || e.contains(top)), isLink: !!top?.closest(".task-card-link") };
      }, [dx, dy]);
    expect(await hit(tags, 4, 4)).toEqual({ inTags: true, isLink: false });
    const card = page.getByTestId(`task-card-${task.taskId}`);
    const box = (await card.boundingBox())!;
    const body = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".task-card-link"), [box.x + box.width - 6, box.y + 6]);
    expect(body).toBe(true);
  });
});
