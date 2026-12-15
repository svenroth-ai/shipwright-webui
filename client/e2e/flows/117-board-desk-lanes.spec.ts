/* Spec 117 companion: campaign and pipeline lane panels across input modes. */
import { test, expect } from "@playwright/test";

import { cleanupBoard, type BoardFixture } from "../helpers/board-fixture";
import { openBoardDesk as open, seedBoardDesk } from "../helpers/board-desk-fixture";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { DESKTOP, PHONE, TABLET_WIDE } from "../helpers/motion-measure";
import { PIPELINE_RUN_ID as RUN_ID } from "../helpers/pipeline-fixture";
import { measure } from "../helpers/touch-measure";

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoardDesk(page, request);
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

for (const [name, viewport, touch] of [["390", PHONE, true], ["1180", TABLET_WIDE, true], ["1440", DESKTOP, false]] as const) {
  test.describe(`an opened panel at ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test(`is one card with its actions in view and closes from its X (${name})`, async ({ page }) => {
      seedCampaigns(board!.project.path, [{ slug: "desk-demo", status: "active", total: 5, done: 2 }]);
      await open(page);
      await page.getByTestId("campaign-strip-desk-demo-toggle").click();
      const card = page.getByTestId("campaign-lane-card-desk-demo");
      await expect(card).toHaveCSS("border-top-width", "0px");
      const last = card.getByRole("button").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => {
          const el = document.querySelector(".scene-fore")!;
          return el.scrollHeight - el.clientHeight;
        }),
      ).toBeLessThanOrEqual(0);
      // opened, the line drops its button: the card carries the action
      await expect(page.getByTestId("campaign-strip-desk-demo").getByTestId("strip-campaign-step-launch-desk-demo")).toBeHidden();
      // one bordered row per step
      await expect(card.getByTestId(/^campaign-step-S/).first()).toHaveCSS("border-top-width", "1px");
      const close = page.getByTestId("campaign-strip-desk-demo-close");
      expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(touch ? 44 : 32);
      await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
      const next = page.getByTestId(/^master-card-continue-/);
      await expect(next).toBeVisible();
      await expect(next).toHaveText("Launch design");
      await expect(page.getByTestId(`master-card-progress-${RUN_ID}`)).toContainText("phases done");
      await expect(page.getByTestId(`strip-continue-${RUN_ID}`)).toBeHidden();
      await expect(page.getByTestId(`master-card-children-${RUN_ID}`).locator("li.lane-step").first()).toHaveCSS("border-top-width", "1px");
      expect(await next.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      if (touch) expect(await measure(page, "smallTargets(44)")).toEqual([]);
      if (name === "1180") await expect(page.locator(".page-head .fit-label").first()).toBeVisible();
      await close.click();
      await expect(card).toHaveCount(0);
      const spill = await page.evaluate(() => {
        const el = document.querySelector(".scene-fore")!;
        return el.scrollHeight - el.clientHeight;
      });
      expect(spill).toBeLessThanOrEqual(0);
    });
  });
}

for (const [name, viewport, touch] of [["390", PHONE, true], ["1180", TABLET_WIDE, true], ["1440", DESKTOP, false]] as const) {
  test.describe(`the closed campaign line at ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test(`carries the button that launches or starts, beside the toggle (${name})`, async ({ page }) => {
      await open(page);
      const strip = page.getByTestId("campaign-strip-desk-demo");
      const button = strip.getByRole("button", { name: /^Launch / });
      await expect(button).toBeVisible();
      expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(52);
      if (touch) {
        // 32px drawn, 44px to the finger
        const box = (await button.boundingBox())!;
        const hit = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("data-testid"),
          [box.x + box.width / 2, box.y - 5],
        );
        expect(hit).toContain("strip-campaign-step-launch-");
      }
      await button.click();
      await expect(page.getByRole("dialog")).toContainText("/shipwright-iterate");
      await expect(page.getByTestId("campaign-strip-desk-demo-toggle")).toHaveAttribute("aria-expanded", "false");
    });
  });
}

test.describe("a long campaign list beside an opened pipeline", { tag: ["@FR-01.33"] }, () => {
  test.use({ viewport: DESKTOP });

  test("keeps the closed campaigns within two fifths of the window and scrolls them", async ({ page }) => {
    seedCampaigns(
      board!.project.path,
      Array.from({ length: 12 }, (_, i) => ({ slug: `many-${i + 1}`, status: "active" as const, total: 2, done: 0 })),
    );
    await open(page);
    await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
    await expect(page.getByTestId(`master-card-children-${RUN_ID}`)).toBeVisible();
    const list = page.getByTestId("task-board-campaigns-scroll");
    await expect(page.getByTestId("campaign-strip-many-12")).toHaveCount(1);
    const g = await list.evaluate((el) => ({ shown: el.clientHeight, all: el.scrollHeight, overflow: getComputedStyle(el).overflowY }));
    expect(g.shown).toBeLessThanOrEqual(DESKTOP.height * 0.4 + 1);
    expect(g.all).toBeGreaterThan(g.shown);
    expect(g.overflow).toBe("auto");
    // an opened campaign still lifts the cap
    await page.getByTestId("campaign-strip-many-1-toggle").click();
    await expect.poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });
});
