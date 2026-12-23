/*
 * Spec 118b — Inbox and Triage text sizes by input (FR-01.38): one step larger on
 * touch, unchanged with a mouse; the upright tablet's detail sheet has the grab
 * handle; the phone decline sheet stays usable above the keyboard.
 */
import { test, expect, type Page } from "@playwright/test";

import { mockInbox } from "../helpers/inbox-fixture";

async function sizes(page: Page, selectors: Record<string, string>): Promise<Record<string, string>> {
  return page.evaluate(
    (map) => Object.fromEntries(Object.entries(map).map(([k, s]) => [k, getComputedStyle(document.querySelector(s)!).fontSize])),
    selectors,
  );
}

const LIST = {
  title: ".rowc .rowc-title",
  pill: ".toggle-pill",
  banner: ".inbox-banner",
  group: ".inbox-group-head",
  excerpt: ".rowc-excerpt",
  age: ".rowc-age",
};

async function open(page: Page): Promise<void> {
  await mockInbox(page);
  await page.goto("/inbox");
  await expect(page.getByTestId("inbox-assistant-item-item-1")).toBeVisible();
  await expect(page.getByTestId("inbox-card-q-a")).toBeVisible();
}

for (const width of [820, 1180]) {
  test.describe(`touch text sizes at ${width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 820 }, hasTouch: true, isMobile: true });

    test("rows, pills, banners and group heads are a step larger", async ({ page }) => {
      await open(page);
      // pills are the exception on a tablet: the mouse size (touch-tablet.css); a phone keeps 16px
      expect(await sizes(page, LIST)).toEqual({ title: "16px", pill: "13px", banner: "16px", group: "17px", excerpt: "13px", age: "13px" });
    });
  });
}

test.describe("touch text sizes on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("has the same text sizes as a tablet", async ({ page }) => {
    await open(page);
    expect(await sizes(page, LIST)).toEqual({ title: "16px", pill: "16px", banner: "16px", group: "17px", excerpt: "13px", age: "13px" });
  });

  test("the decline sheet keeps its field and button above the keyboard", async ({ page }) => {
    await open(page);
    await page.getByTestId("inbox-row-item-1-more").click();
    await page.getByTestId("inbox-row-item-1-menu-decline").click();
    const reason = page.getByTestId("inbox-row-decline-item-1-decline-reason");
    await reason.click();
    // What the shell sets when a soft keyboard covers the lower 360px (headless has none).
    await page.evaluate(() => {
      const root = document.documentElement;
      root.setAttribute("data-kbd-open", "");
      root.style.setProperty("--app-vh", "484px");
      root.style.setProperty("--app-bottom", "360px");
    });
    for (const el of [reason, page.getByTestId("inbox-row-decline-item-1-decline-submit")]) {
      await expect.poll(async () => {
        const box = (await el.boundingBox())!;
        return box.y >= 0 && box.y + box.height <= 485;
      }).toBe(true);
    }
    // The Inbox's own fit rule decides this sheet: it never shrinks (a shared rule once overrode it).
    await expect(page.getByTestId("inbox-row-decline-item-1-decline-panel").locator(".form-sheet")).toHaveCSS("flex-shrink", "0");
  });
});

test.describe("text sizes with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("are the desktop sizes", async ({ page }) => {
    await open(page);
    expect(await sizes(page, LIST)).toEqual({ title: "14px", pill: "14px", banner: "13px", group: "16px", excerpt: "12px", age: "12px" });
  });
});

test.describe("detail sheet of an upright tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test("has the grab handle and reads the question at 16px", async ({ page }) => {
    await open(page);
    await page.getByTestId("inbox-assistant-item-title-item-1").click();
    await expect(page.locator(".sw-sheet--bottom .sw-sheet-grab")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("inbox-row-title-q-a").click();
    await expect(page.getByTestId("inbox-question-text-q-a")).toBeVisible();
    expect(await sizes(page, { text: '[data-testid="inbox-question-text-q-a"] p' })).toEqual({ text: "16px" });
  });
});

const tile = (page: Page) => page.locator(".detail-icon").evaluate((el) => getComputedStyle(el).backgroundColor);

for (const width of [390, 820]) {
  test.describe(`question details at ${width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 1180 }, hasTouch: true, isMobile: true });

    test("tints the tile by the entry's type and stacks the buttons on a phone only", async ({ page }) => {
      await open(page);
      await page.getByTestId("inbox-row-title-q-a").click();
      await expect(page.getByTestId("inbox-open-task-q-a")).toBeVisible();
      expect(await tile(page)).toBe("rgb(239, 248, 255)");
      const [first, second] = await page.locator(".detail-foot > button").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
      if (width === 390) {
        expect(second.top).toBeGreaterThanOrEqual(first.bottom);
        expect([first.width, second.width]).toEqual([width - 32, width - 32]);
        expect([first.height, second.height]).toEqual([48, 48]);
      } else {
        expect(second.top).toBe(first.top);
      }
    });
  });
}

test.describe("question details with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("keeps the grey tile in the side panel", async ({ page }) => {
    await open(page);
    await page.getByTestId("inbox-row-title-q-a").click();
    await expect(page.getByTestId("inbox-open-task-q-a")).toBeVisible();
    expect(await tile(page)).toBe("rgb(228, 223, 218)");
  });
});

for (const width of [820, 1180]) {
  test.describe(`tablet row dialogs at ${width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: { width, height: width === 820 ? 1180 : 820 }, hasTouch: true, isMobile: true });

    test("Decline has its subtitle and a finger-sized close button", async ({ page }) => {
      await open(page);
      await page.getByTestId("inbox-row-item-1-more").click();
      await page.getByTestId("inbox-row-item-1-menu-decline").click();
      const dialog = page.getByRole("dialog", { name: "Decline" });
      await expect(dialog).toHaveAccessibleDescription("Nothing is sent until you press Decline.");
      const close = dialog.getByRole("button", { name: "Close" });
      const box = (await close.boundingBox())!;
      expect([box.width, box.height]).toEqual([44, 44]);
      await close.click();
      await expect(dialog).toHaveCount(0);
    });
  });
}

test.describe("list beside the panel on a sideways tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test("keeps 52% of the page body", async ({ page }) => {
    await open(page);
    await page.getByTestId("inbox-assistant-item-title-item-1").click();
    await expect(page.getByTestId("inbox-assistant-item-detail-item-1")).toBeVisible();
    const share = await page.evaluate(() => document.querySelector(".inbox-scroll")!.getBoundingClientRect().width / document.querySelector(".inbox-body")!.getBoundingClientRect().width);
    expect(share).toBeCloseTo(0.52, 2);
  });
});
