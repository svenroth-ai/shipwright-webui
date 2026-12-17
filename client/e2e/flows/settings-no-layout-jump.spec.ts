/*
 * Settings on a desktop: switching section must not move the navigation or the card sideways.
 *
 * Reminder mail, Stack profiles and Configure actions are taller than a laptop window, so their body gets a
 * scrollbar; the short sections do not. A scrollbar that appears only for some sections takes its width out of the
 * centred content, and navigation and card jump by half of it. Playwright hides scrollbars in headless by default
 * (`--hide-scrollbars`), which would make this invisible, so the default is switched off: the browser draws the
 * classic scrollbar a Windows desktop has.
 */
import { test, expect } from "@playwright/test";

test.use({
  viewport: { width: 1440, height: 640 },
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
});

const SECTIONS = ["terminal", "reminder-mail", "stack-profiles", "actions", "task-states"] as const;

test.describe("Settings layout does not jump between sections", { tag: ["@FR-01.38"] }, () => {
  test("navigation and card keep their left edge in every section", async ({ page }) => {
    const nav: Record<string, number> = {};
    const card: Record<string, number> = {};
    for (const id of SECTIONS) {
      await page.goto(`/settings/${id}`);
      await page.getByTestId("settings-side-nav").waitFor();
      const area = page.getByTestId("settings-card-area");
      await area.waitFor();
      nav[id] = (await page.getByTestId("settings-side-nav").boundingBox())!.x;
      card[id] = (await area.boundingBox())!.x;
    }
    const first = SECTIONS[0];
    for (const id of SECTIONS) {
      expect(nav[id], `navigation moved in ${id} (all: ${JSON.stringify(nav)})`).toBeCloseTo(nav[first], 0);
      expect(card[id], `card area moved in ${id} (all: ${JSON.stringify(card)})`).toBeCloseTo(card[first], 0);
    }
  });
});
