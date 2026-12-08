/*
 * Spec 119 — Triage on phone, tablet and desktop (FR-01.38,
 * iterate-2026-12-08-6-triage).
 *
 * Mouse: details open in a panel level with the list; Escape closes it and focus
 * returns to the row. Touch: the three dots and the swipe offer the actions and
 * a swipe alone sends nothing; Fix now opens the New Task dialog filled in and
 * no terminal; a typed reason survives turning the device. Every width: no
 * sideways scroll, 12px text, 44px targets on touch.
 * Set TRIAGE_SHOTS to a folder to keep the screenshots.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { expectWideActions, touchSwipe } from "../helpers/inbox-swipe";
import { measure } from "../helpers/touch-measure";
import { CRIT, HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TABLET_WIDE = { width: 1180, height: 820 };
const DESKTOP = { width: 1440, height: 900 };
const SHOTS = process.env.TRIAGE_SHOTS;

let seeded: SeededProject[] = [];

test.beforeEach(async ({ request }) => {
  seeded = await seedTriageDevices(request);
});

test.afterEach(async ({ request }) => {
  for (const project of seeded) await cleanupProject(request, project);
});

/** Every request that would change a triage item. */
function writes(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && /triage/.test(r.url())) sent.push(`${r.method()} ${r.url()}`);
  });
  return sent;
}

async function open(page: Page): Promise<void> {
  await page.goto("/triage");
  await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible({ timeout: 35_000 });
  await expect(page.getByTestId("triage-item-trg-1190b001")).toBeVisible({ timeout: 35_000 });
}

async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.evaluate(() => {
    document.querySelector(".triage-pills")?.scrollTo(0, 0);
    if (!document.querySelector('[role="dialog"]')) document.querySelector(".inbox-scroll")?.scrollTo(0, 0);
  });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

async function expectTouchClean(page: Page, where: string): Promise<void> {
  expect.soft(await measure(page, "smallText(12)"), `${where}: text`).toEqual([]);
  expect.soft(await measure(page, "smallFields(16)"), `${where}: fields`).toEqual([]);
  expect.soft(await measure(page, "smallTargets(44)"), `${where}: targets`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${where}: overflow`).toBeLessThanOrEqual(0);
}

async function openDetails(page: Page, id: string): Promise<Locator> {
  await page.getByTestId(`triage-item-${id}-title`).click();
  const details = page.getByTestId("triage-detail-modal");
  await expect(details).toBeVisible();
  return details;
}

/** The details panel starts where the list starts, and Escape goes back to the row. */
async function expectPanel(page: Page): Promise<void> {
  await openDetails(page, HIGH);
  const panel = (await page.locator(".inbox-panel").boundingBox())!;
  const list = (await page.getByTestId("triage-summary").boundingBox())!;
  expect(Math.abs(panel.y - list.y), "panel level with the list").toBeLessThanOrEqual(1);
  expect(panel.x).toBeGreaterThan(list.x);
}

async function expectEscapeReturns(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("triage-detail-modal")).toHaveCount(0);
  await expect(page.getByTestId(`triage-item-${HIGH}-title`)).toBeFocused();
}

test.describe("triage with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("hover buttons, details beside the list, Escape returns to the row", async ({ page }) => {
    await open(page);
    await shot(page, "1440-list");
    const zone = page.getByTestId(`triage-row-actions-${HIGH}`);
    await expect(zone).toBeHidden();
    await page.getByTestId(`triage-item-${HIGH}`).hover();
    await expect(zone).toBeVisible();
    await shot(page, "1440-hover");
    await zone.getByTestId(`triage-card-dismiss-${HIGH}`).click();
    await shot(page, "1440-dismiss");
    await page.keyboard.press("Escape");
    await page.getByTestId(`triage-item-${HIGH}`).hover();
    await zone.getByTestId(`triage-card-promote-${HIGH}`).click();
    await expect(page.getByTestId("triage-promote-modal")).toBeVisible();
    await shot(page, "1440-promote");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("triage-promote-modal")).toHaveCount(0);
    await page.getByTestId(`triage-item-${HIGH}`).hover();
    await zone.getByTestId(`triage-snooze-menu-${HIGH}`).click();
    await shot(page, "1440-snooze");
    await page.keyboard.press("Escape");
    await page.getByTestId("triage-filter-menu-trigger").click();
    await shot(page, "1440-filters");
    await page.keyboard.press("Escape");

    await expectPanel(page);
    await shot(page, "1440-detail");
    await expectEscapeReturns(page);
  });

  test("keyboard: tab into a row shows its buttons and Enter on the title opens the details", async ({ page }) => {
    await open(page);
    await page.getByTestId(`triage-item-${HIGH}-title`).focus();
    await expect(page.getByTestId(`triage-row-actions-${HIGH}`)).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("triage-detail-modal")).toBeVisible();
    await expectEscapeReturns(page);
  });
});

test.describe("triage on a tablet held sideways", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: TABLET_WIDE, hasTouch: true, isMobile: true });

  test("details beside the list, level with it; Escape returns", async ({ page }) => {
    await open(page);
    await expectTouchClean(page, "1180 list");
    await shot(page, "1180-list");
    await expectPanel(page);
    await expectTouchClean(page, "1180 detail");
    await shot(page, "1180-detail");
    await expectEscapeReturns(page);
  });
});

for (const [name, viewport] of [["390", PHONE], ["820", TABLET], ["1180", TABLET_WIDE]] as const) {
  test.describe(`triage by touch at ${name}px`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("three dots and swipe offer the actions; nothing is sent by opening them", async ({ page }) => {
      const sent = writes(page);
      await open(page);
      await expectTouchClean(page, `${name} list`);
      await shot(page, `${name}-list`);

      const row = page.getByTestId(`triage-item-${HIGH}`);
      await touchSwipe(page, row, 110);
      await expect(row.getByRole("button", { name: "Fix now" })).toBeVisible();
      await expectWideActions(row);
      await shot(page, `${name}-swipe-right`);
      await touchSwipe(page, row, -110);
      await touchSwipe(page, row, -110);
      await expect(row.getByRole("button", { name: "Snooze" })).toBeVisible();
      await shot(page, `${name}-swipe-left`);
      await touchSwipe(page, row, 250);

      await page.reload();
      await open(page);
      const more = page.getByTestId(`triage-row-${HIGH}-more`);
      await more.click();
      const menu = page.getByRole("dialog").last();
      await settled(menu);
      for (const entry of ["Open details", "Fix now", "Promote", "Snooze…", "Dismiss…", "Edit title and severity", "Copy id"]) {
        await expect(menu.getByRole("button", { name: entry })).toBeVisible();
      }
      await shot(page, `${name}-menu`);

      await menu.getByRole("button", { name: "Dismiss…" }).click();
      const dismiss = page.getByTestId("triage-dismiss-dialog");
      await expect(dismiss).toBeVisible();
      await settled(dismiss);
      await expectTouchClean(page, `${name} dismiss`);
      await shot(page, `${name}-dismiss`);
      await page.keyboard.press("Escape");
      await expect(dismiss).toHaveCount(0);

      await more.click();
      await page.getByRole("button", { name: "Snooze…" }).click();
      const snooze = page.getByTestId("triage-snooze-sheet");
      await expect(snooze).toBeVisible();
      await settled(snooze);
      await shot(page, `${name}-snooze`);
      await page.keyboard.press("Escape");
      await expect(snooze).toHaveCount(0);

      await more.click();
      await page.getByRole("button", { name: "Promote" }).click();
      const promote = page.getByTestId("triage-promote-modal");
      await expect(promote).toBeVisible();
      await settled(promote);
      await shot(page, `${name}-promote`);
      await page.keyboard.press("Escape");
      await expect(promote).toHaveCount(0);

      await more.click();
      await page.getByRole("button", { name: "Edit title and severity" }).click();
      const edit = page.getByTestId("triage-edit-dialog");
      await expect(edit).toBeVisible();
      await settled(edit);
      await shot(page, `${name}-edit`);
      await page.keyboard.press("Escape");
      await expect(edit).toHaveCount(0);

      expect(sent, "no write until a form's button is pressed").toEqual([]);
    });

    test("details slide up; Fix now opens the New Task dialog filled in, no terminal", async ({ page }) => {
      test.skip(name === "1180", "sideways: the details are a side panel, covered above");
      await open(page);
      const details = await openDetails(page, HIGH);
      await settled(page.locator(".sw-sheet").first());
      await expectTouchClean(page, `${name} detail`);
      await shot(page, `${name}-detail`);
      const box = (await page.locator(".sw-sheet").first().boundingBox())!;
      expect(box.width, "a bottom sheet, not a side panel").toBeGreaterThanOrEqual(viewport.width - 1);
      await details.getByTestId("triage-fix-now").click();
      await expect(page.getByTestId("triage-detail-modal")).toHaveCount(0);
      const dialog = page.getByRole("dialog").last();
      await expect(dialog.locator('input[value*="Settings page keeps the old theme"]')).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/triage");
      await expect(page.locator(".xterm")).toHaveCount(0);
      await shot(page, `${name}-fix-now`);
    });

    test("view controls: filter pills and the view sheet or header menus", async ({ page }) => {
      await open(page);
      if (name === "390") {
        await page.getByTestId("triage-view-button").click();
        const sheet = page.getByTestId("triage-view-sheet");
        await settled(sheet);
        await shot(page, `${name}-filters`);
        await expectTouchClean(page, `${name} view sheet`);
      } else {
        await page.getByTestId("triage-filter-menu-trigger").click();
        await shot(page, `${name}-filters`);
        await page.keyboard.press("Escape");
        const legend = page.getByTestId("triage-legend-button");
        if (await legend.isVisible()) {
          await legend.click();
          await shot(page, `${name}-legend`);
        }
      }
    });
  });
}

for (const [name, viewport] of [["820", TABLET], ["1180", TABLET_WIDE]] as const) {
  test.describe(`details actions on a touch tablet ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("Snooze opens the shell sheet, as from the row, and sends nothing by itself", async ({ page }) => {
      const sent = writes(page);
      await open(page);
      const details = await openDetails(page, HIGH);
      await details.getByTestId("triage-snooze").click();
      const sheet = page.getByTestId("triage-snooze-sheet");
      await expect(sheet).toBeVisible();
      await expect(page.getByTestId("triage-snooze-popover")).toHaveCount(0);
      // On top of the details, so it can be tapped.
      await page.getByTestId("triage-snooze-tomorrow").click({ trial: true });
      await shot(page, `${name}-detail-snooze`);
      expect(sent).toEqual([]);
    });
  });
}

test.describe("turning a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true });

  test("a typed reason survives the move from sheet to panel and back", async ({ page }) => {
    await open(page);
    await openDetails(page, HIGH);
    await page.getByTestId("triage-action-reason").fill("waiting for the next sprint");
    await page.setViewportSize(TABLET_WIDE);
    await expect(page.locator(".inbox-panel").getByTestId("triage-action-reason")).toHaveValue("waiting for the next sprint");
    await page.setViewportSize(TABLET);
    await expect(page.getByTestId("triage-action-reason")).toHaveValue("waiting for the next sprint");

    await page.getByTestId("triage-edit-toggle").click();
    await page.getByTestId("triage-amend-title").fill("A new title that is not saved yet");
    await page.setViewportSize(TABLET_WIDE);
    await expect(page.getByTestId("triage-amend-title")).toHaveValue("A new title that is not saved yet");
  });
});
