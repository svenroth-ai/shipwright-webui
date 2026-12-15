import { expect, test as base, type Locator, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "./board-fixture";
import { seedCampaigns } from "./campaign-fixture";
import { seedPipeline } from "./pipeline-fixture";
import { measure } from "./touch-measure";

export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 820, height: 1180 };
export const DESKTOP = { width: 1440, height: 900 };

export const test = base.extend<{ board: BoardFixture }>({
  board: [async ({ page, request }, use) => {
    const board = await seedBoard(page, request, "116-board");
    try {
      seedCampaigns(board.project.path, [{ slug: "board-demo", status: "active", total: 3, done: 1 }]);
      seedPipeline(board.project.path);
      await use(board);
    } finally {
      await cleanupBoard(request, board);
    }
  }, { auto: true }],
});

export async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("task-board-page")).toBeVisible();
  await expect(page.getByTestId("task-board-campaigns-lane").or(page.getByTestId("phone-board-filter")).first()).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Wait out the sheet's slide-in before measuring what is inside it. */
export async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

export async function expectTouchClean(page: Page): Promise<void> {
  expect(await measure(page, "smallText(12)")).toEqual([]);
  expect(await measure(page, "smallFields(16)")).toEqual([]);
  expect(await measure(page, "smallTargets(44)")).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

export async function expectLanesRemembered(page: Page): Promise<void> {
  for (const lane of ["task-board-pipelines-lane", "task-board-campaigns-lane"]) {
    await page.getByTestId(`${lane}-collapse`).click();
  }
  await page.reload();
  for (const lane of ["task-board-pipelines-lane", "task-board-campaigns-lane"]) {
    await expect(page.getByTestId(`${lane}-collapse`)).toHaveAttribute("aria-expanded", "false");
    expect((await page.getByTestId(lane).boundingBox())!.height, `${lane} is one line`).toBeLessThanOrEqual(52);
  }
}
