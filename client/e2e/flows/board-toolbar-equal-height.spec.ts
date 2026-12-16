/*
 * Spec — board-toolbar-equal-height (iterate-2026-10-10-triage-paint-toolbar-height).
 * Sven (iPad, 2026-10-10): the Task Board's header controls were not equally
 * tall (project dropdown 38 / Board-List 47 / filter 44 / density 44 on touch).
 * Real-browser geometry — jsdom has no layout engine.
 * iterate-2026-12-08-1-board-phone: a phone has no header toolbar any more; its
 * controls are the column switch and the filter button, checked here instead.
 */
import { test, expect } from "@playwright/test";
import { cleanupTaskCwd, seedTask, type SeededTask } from "../helpers/fixtures";

let task: SeededTask;
test.beforeEach(async ({ request }) => {
  task = await seedTask(request, { title: `toolbar-${Date.now()}` });
});
test.afterEach(async ({ request }) => {
  await cleanupTaskCwd(request, task);
});

const IDS = [
  "project-filter-dropdown",
  "view-toggle-root",
  "board-filter-menu-trigger",
  "density-toggle",
];

// @covers FR-01.38
test("board toolbar controls are exactly equally tall and share one row", async ({ page }) => {
  await page.goto("/");
  if ((await page.evaluate(() => innerWidth)) < 600) {
    const filter = page.getByTestId("phone-board-filter");
    await expect(filter).toBeVisible({ timeout: 35_000 });
    const button = (await filter.boundingBox())!;
    const columns = (await page.getByTestId("phone-board-columns").boundingBox())!;
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(columns.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(button.y + button.height / 2 - (columns.y + columns.height / 2))).toBeLessThanOrEqual(2);
    return;
  }
  await expect(page.getByTestId("view-toggle-root")).toBeVisible({ timeout: 35_000 });
  const wide = (await page.evaluate(() => innerWidth)) >= 768;
  const boxes: { id: string; y: number; h: number }[] = [];
  for (const id of IDS) {
    const loc = page.getByTestId(id).first();
    if (!(await loc.isVisible())) continue; // phone hides some controls
    const b = (await loc.boundingBox())!;
    boxes.push({ id, y: b.y, h: b.height });
  }
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  expect(boxes[0].h, "absolute toolbar control height").toBeCloseTo(touch ? 44 : 36, 0);
  for (const id of ["view-toggle-board", "view-toggle-list"]) {
    const b = await page.getByTestId(id).boundingBox();
    if (!b) continue;
    if (!touch) {
      // design-check A4: a 36 px track, 28 px segments, a 4 px inset on every side
      expect(b.height, `${id} segment`).toBeCloseTo(28, 0);
      const root = (await page.getByTestId("view-toggle-root").boundingBox())!;
      expect(b.y - root.y, `${id} top inset`).toBeCloseTo(4, 0);
      expect(root.y + root.height - (b.y + b.height), `${id} bottom inset`).toBeCloseTo(4, 0);
    } else {
      // touch: the 44 px target is the segment plus its ::after, so a point 4 px above it still hits the segment
      const hit = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest("[role=radio]")?.getAttribute("data-testid"), [b.x + b.width / 2, b.y - 3]);
      expect(hit, `${id} touch hit area`).toBe(id);
    }
  }
  await expect(page.getByTestId("view-toggle-root")).toHaveClass(/sw-seg--dark/);
  expect(boxes.length, "at least the dropdown and the view toggle render").toBeGreaterThanOrEqual(2);
  for (const b of boxes) {
    expect(b.h, `${b.id} height`).toBeCloseTo(boxes[0].h, 0);
    // A phone stacks the dropdown above the view toggle by design: one row only from tablet up.
    if (wide) expect(b.y, `${b.id} top`).toBeCloseTo(boxes[0].y, 0);
  }
});
