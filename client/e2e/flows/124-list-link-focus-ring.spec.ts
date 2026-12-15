/**
 * Spec 124b - the board List view title link shows the same teal focus ring as the board card link
 * (FR-01.38, mobile-app-polish unit 5): 2px solid var(--accent), offset 2px, at 1440, 1180 and 820.
 *
 * @covers FR-01.38
 */
import { test, expect } from "@playwright/test";
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject, type SeededProject, type SeededTask } from "../helpers/fixtures";

const SIZES = {
  "1440": { viewport: { width: 1440, height: 900 }, hasTouch: false },
  "1180": { viewport: { width: 1180, height: 820 }, hasTouch: true },
  "820": { viewport: { width: 820, height: 1180 }, hasTouch: true },
} as const;

let project: SeededProject;
let task: SeededTask;

test.describe("list row focus ring", { tag: ["@FR-01.38"] }, () => {
  test.beforeEach(async ({ page, request }) => {
    project = await seedProject(request, { name: "Spec 124b harbour", adopted: true, files: { "shipwright_events.jsonl": "\n" } });
    task = await seedTask(request, { title: "Spec 124b task", projectId: project.projectId, cwd: project.path });
    await setActiveProject(page, project.projectId);
  });
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, task);
    await cleanupProject(request, project);
  });

  for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
    test.describe(`@${size}`, () => {
      test.use({ ...SIZES[size], contextOptions: { reducedMotion: "reduce" } });
      test(`the list title link carries the teal 2px ring with a 2px offset @${size}`, async ({ page }) => {
        await page.goto("/?view=list");
        const link = page.getByTestId(`task-list-link-${task.taskId}`);
        await expect(link).toBeVisible({ timeout: 20_000 });
        await page.keyboard.press("Tab");
        await link.focus();
        await expect(link).toBeFocused();
        // outline sits under `transition: all`; read the settled value, not the first frame
        const read = () => link.evaluate((e) => {
          const c = getComputedStyle(e);
          const probe = document.createElement("span");
          probe.style.color = "var(--accent, #0E7A6B)";
          e.parentElement!.appendChild(probe);
          const accent = getComputedStyle(probe).color;
          probe.remove();
          return { color: c.outlineColor === accent ? "accent" : c.outlineColor, style: c.outlineStyle, width: c.outlineWidth, offset: c.outlineOffset };
        });
        await expect.poll(read, { timeout: 5_000 }).toEqual({ color: "accent", style: "solid", width: "2px", offset: "2px" });
      });
    });
  }
});
