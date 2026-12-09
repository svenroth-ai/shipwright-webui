/*
 * Spec 119c — Triage on a touch tablet: what the details and the row menu do
 * (FR-01.38). Snooze and Dismiss ask first and send nothing by themselves, the
 * menu stays on the screen, and typed text survives turning the device.
 * Set TRIAGE_SHOTS to a folder to keep the screenshots.
 */
import { test, expect, type Locator } from "@playwright/test";

import { cleanupProject, type SeededProject } from "../helpers/fixtures";
import { HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { TABLET, TABLET_WIDE, open, openDetails, settled, shot, writes } from "../helpers/triage-devices-page";

let seeded: SeededProject[] = [];

test.beforeEach(async ({ request }) => {
  seeded = await seedTriageDevices(request);
});

test.afterEach(async ({ request }) => {
  for (const project of seeded) await cleanupProject(request, project);
});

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

    test("Dismiss in the details asks through its form: one tap sends nothing", async ({ page }) => {
      const sent = writes(page);
      await open(page);
      const details = await openDetails(page, HIGH);
      await details.getByTestId("triage-action-reason").fill("not this sprint");
      await details.getByTestId("triage-dismiss").click();
      await expect(page.getByTestId("triage-dismiss-dialog")).toBeVisible();
      await expect(page.getByTestId("triage-dismiss-dialog-reason")).toHaveValue("not this sprint");
      expect(sent).toEqual([]);
    });

    test("the row menu and its Snooze list stay on the screen from the lowest row", async ({ page }) => {
      await open(page);
      const dots = page.locator('[data-testid^="triage-row-"][data-testid$="-more"]');
      const lowest = async () => {
        let at = 0;
        for (let i = 0; i < (await dots.count()); i++) {
          const box = await dots.nth(i).boundingBox();
          if (box && box.y + box.height <= viewport.height - 90) at = i;
        }
        return dots.nth(at);
      };
      const onScreen = async (sheet: Locator) => {
        await settled(sheet);
        await expect
          .poll(async () => {
            const box = (await sheet.boundingBox())!;
            return box.y >= 0 && box.y + box.height <= viewport.height;
          })
          .toBe(true);
      };
      const more = await lowest();
      const base = (await more.getAttribute("data-testid"))!.replace(/-more$/, "");
      await more.click();
      const menu = page.getByTestId(`${base}-menu`);
      await onScreen(menu);
      await expect(menu.getByRole("button", { name: "Copy id" })).toBeInViewport({ ratio: 1 });
      await menu.getByRole("button", { name: "Snooze…" }).click();
      const snooze = page.getByTestId("triage-snooze-sheet");
      await onScreen(snooze);
      await expect(snooze.getByTestId("triage-snooze-pick")).toBeInViewport({ ratio: 1 });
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
