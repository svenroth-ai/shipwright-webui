/*
 * Spec 118 — the Inbox on phone, tablet and desktop (FR-01.38,
 * iterate-2026-12-08-5-inbox).
 *
 * Mouse: a row's buttons appear on hover and keyboard focus without changing the
 * row's height; details open in a panel level with the list; Escape closes it.
 * Touch: the three dots and the swipe offer the same actions and a swipe alone
 * sends nothing; Decline asks for the reason; typed text survives turning the
 * device. Every width: no sideways scroll, 12px text, 44px targets on touch. The
 * three-dot menu leads with "Open details" and marks its row while it is open.
 * The Inbox's sources are route-mocked so the content is controlled exactly.
 * Set INBOX_SHOTS to a folder to keep the screenshots.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

import { contrastRatio } from "../helpers/contrast";
import { mockInbox } from "../helpers/inbox-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TABLET_WIDE = { width: 1180, height: 820 };
const DESKTOP = { width: 1440, height: 900 };

const SHOTS = process.env.INBOX_SHOTS;

async function open(page: Page): Promise<void> {
  await page.goto("/inbox");
  await expect(page.getByTestId("inbox-card-q-a")).toBeVisible();
  await expect(page.getByTestId("inbox-assistant-item-item-1")).toBeVisible();
  await expect(page.getByTestId("inbox-card-trg-9c8d7e6f").or(page.getByRole("button", { name: "Revisit the slow nightly build" })).first()).toBeVisible();
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  // The measurements scroll things into view: shoot the filters from their start.
  await page.evaluate(() => document.querySelector(".inbox-filter-bar")?.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

async function touchSwipe(page: Page, target: Locator, dx: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width / 2 - dx / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + (dx * i) / 8, y }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** Whether a row's title is underlined and its three-dot button filled. */
async function menuMarks(page: Page): Promise<{ underline: string; fill: string; ring: string }> {
  return page.evaluate(() => {
    const row = document.querySelector('[data-testid="inbox-assistant-item-item-1"]')!;
    const more = getComputedStyle(row.querySelector(".row-more")!);
    return {
      underline: getComputedStyle(row.querySelector(".inbox-row-title")!).textDecorationLine,
      fill: more.backgroundColor,
      ring: more.outlineStyle,
    };
  });
}
const NO_MARKS = { underline: "none", fill: "rgba(0, 0, 0, 0)", ring: "none" };

async function expectTouchClean(page: Page, where: string): Promise<void> {
  expect(await measure(page, "smallText(12)"), `${where}: text`).toEqual([]);
  expect(await measure(page, "smallFields(16)"), `${where}: fields`).toEqual([]);
  expect(await measure(page, "smallTargets(44)"), `${where}: targets`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${where}: overflow`).toBeLessThanOrEqual(0);
}

/** The title's colour against what is painted behind it (translucent layers blended). */
async function titleContrast(title: Locator): Promise<number> {
  const [fg, bg] = await title.evaluate((el) => {
    const parse = (css: string) => {
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      return Array.from(canvas.getImageData(0, 0, 1, 1).data);
    };
    const layers: number[][] = [];
    for (let p: Element | null = el; p; p = p.parentElement) {
      const c = parse(getComputedStyle(p).backgroundColor);
      if (c[3]! > 0) layers.unshift(c);
      if (c[3] === 255) break;
    }
    const over = (base: number[], c: number[]) => [0, 1, 2].map((i) => (c[i]! * c[3]! + base[i]! * (255 - c[3]!)) / 255);
    const back = layers.reduce(over, [255, 255, 255]);
    const front = over(back, parse(getComputedStyle(el).color));
    const rgb = (c: number[]) => `rgb(${c.map(Math.round).join(", ")})`;
    return [rgb(front), rgb(back)];
  });
  return contrastRatio(fg!, bg!);
}

const ROWS = [
  { row: "inbox-card-q-a", title: "inbox-row-title-q-a", zone: "inbox-row-actions-q-a" },
  { row: "inbox-card-rem-b52e10", title: "inbox-row-title-rem-b52e10", zone: "inbox-row-actions-rem-b52e10" },
  { row: "inbox-assistant-item-item-1", title: "inbox-assistant-item-title-item-1", zone: "inbox-row-actions-item-1" },
];

/** Reminder rows are keyed `<project>:<id>` or `<id>`: find the real key once. */
async function rows(page: Page): Promise<typeof ROWS> {
  const key = (await page.locator('[data-testid^="inbox-card-"][data-testid*="rem-b52e10"]').getAttribute("data-testid"))!.replace("inbox-card-", "");
  return ROWS.map((r) => (r.row.includes("rem-") ? { row: `inbox-card-${key}`, title: `inbox-row-title-${key}`, zone: `inbox-row-actions-${key}` } : r));
}

test.describe("inbox with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("row buttons are invisible at rest, appear on hover and focus, and the row keeps its height", async ({ page }) => {
    await mockInbox(page);
    await open(page);
    await shot(page, "1440-list");
    for (const r of await rows(page)) {
      const row = page.getByTestId(r.row);
      const zone = page.getByTestId(r.zone);
      await page.mouse.move(2, 2);
      await expect(zone, r.row).toBeHidden();
      const rest = (await row.boundingBox())!.height;
      await row.hover();
      await expect(zone, r.row).toBeVisible();
      expect((await row.boundingBox())!.height, `${r.row} on hover`).toBe(rest);
      await page.mouse.move(2, 2);
      await page.getByTestId(r.title).focus();
      await expect(zone, r.row).toBeVisible();
      expect((await row.boundingBox())!.height, `${r.row} on focus`).toBe(rest);
      expect(await titleContrast(page.getByTestId(r.title)), `${r.row} title contrast`).toBeGreaterThanOrEqual(4.5);
      await page.getByTestId(r.title).blur();
    }
    const assistant = page.getByTestId("inbox-assistant-item-item-1");
    await assistant.hover();
    for (const verb of ["approve", "decline", "discuss"]) {
      await expect(page.getByTestId(`inbox-assistant-item-actions-item-1-${verb}`)).toBeVisible();
    }
    await shot(page, "1440-hover");
    expect(await measure(page, "smallText(12)")).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("details open in a panel level with the list; Escape closes it and focus returns to the row", async ({ page }) => {
    await mockInbox(page);
    await open(page);
    for (const size of [DESKTOP, TABLET_WIDE]) {
      await page.setViewportSize(size);
      const title = page.getByTestId("inbox-assistant-item-title-item-1");
      await title.click();
      const panel = page.getByTestId("inbox-detail-panel");
      await expect(page.getByTestId("inbox-assistant-item-detail-item-1")).toBeVisible();
      // Level with the list as it stands unscrolled.
      await page.evaluate(() => document.querySelector(".inbox-scroll")!.scrollTo(0, 0));
      const p = (await panel.boundingBox())!;
      const list = (await page.getByTestId("inbox-list-column").boundingBox())!;
      expect(Math.abs(p.y - list.y), `top at ${size.width}`).toBeLessThanOrEqual(1);
      expect(p.x, "right of the list").toBeGreaterThan(list.x + list.width - 1);
      expect(await titleContrast(panel.getByRole("button", { name: "Discuss" })), "panel buttons stay readable").toBeGreaterThanOrEqual(4.5);
      expect(await titleContrast(panel.getByRole("heading", { name: "Assistant proposes" })), "panel heading").toBeGreaterThanOrEqual(4.5);
      await shot(page, `${size.width}-mouse-detail`);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("inbox-assistant-item-detail-item-1")).toHaveCount(0);
      await expect(title).toBeFocused();
    }
  });
});

for (const size of [PHONE, TABLET, TABLET_WIDE]) {
  test.describe(`inbox by touch at ${size.width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test("the three dots and the swipe offer the same actions, and a swipe sends nothing", async ({ page }) => {
      const sent = await mockInbox(page);
      await open(page);
      await expect(page.locator(".rowc-zone")).toHaveCount(0);
      await expectTouchClean(page, "list");
      await page.evaluate(() => document.querySelector(".inbox-scroll")!.scrollTo(0, 0));
      await shot(page, `${size.width}-list`);

      await page.getByTestId("inbox-row-item-1-more").click();
      const menu = page.getByTestId("inbox-row-item-1-menu");
      await settled(menu);
      const listed = await menu.locator(".sw-action-label").allInnerTexts();
      expect(listed[0]).toBe("Open details");
      const inMenu = listed.slice(1).sort();
      const marked = await menuMarks(page);
      expect(marked.underline, "title while the menu is open").toBe("underline");
      expect(marked.fill, "three dots while the menu is open").not.toBe(NO_MARKS.fill);
      await expectTouchClean(page, "menu");
      await shot(page, `${size.width}-menu`);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);

      const row = page.getByTestId("inbox-assistant-item-item-1");
      const swiped: string[] = [];
      await touchSwipe(page, row, size.width * 0.6);
      swiped.push(...(await row.locator(".swipe-act").allInnerTexts()));
      expect(await menuMarks(page), "nothing left on the row after a swipe").toEqual(NO_MARKS);
      await shot(page, `${size.width}-swipe-right`);
      await touchSwipe(page, row, -size.width * 0.6);
      await expect(row.locator(".swipe-act")).toHaveCount(0);
      await touchSwipe(page, row, -size.width * 0.6);
      swiped.push(...(await row.locator(".swipe-act").allInnerTexts()));
      await shot(page, `${size.width}-swipe-left`);
      expect(swiped.map((s) => s.trim()).sort()).toEqual(inMenu);
      expect(sent, "a swipe never decides").toEqual([]);

      await page.getByTestId("inbox-row-item-1-swipe-decline").click();
      const reason = page.getByTestId("inbox-row-decline-item-1-decline-reason");
      await expect(reason).toHaveAttribute("maxlength", "2000");
      const panel = page.getByTestId("inbox-row-decline-item-1-decline-panel");
      await settled(panel);
      if (size === PHONE) {
        await reason.blur();
        await expect(page.getByTestId("inbox-row-decline-item-1-decline-submit")).toBeInViewport({ ratio: 1 });
        await expect(reason).toBeInViewport({ ratio: 1 });
        expect((await panel.boundingBox())!.height, "as high as its content").toBeLessThan(size.height * 0.6);
      }
      await expectTouchClean(page, "decline");
      await shot(page, `${size.width}-decline`);
      expect(sent).toEqual([]);
    });

    test("details and the new reminder form fit the screen", async ({ page }) => {
      await mockInbox(page);
      await open(page);
      await page.getByTestId("inbox-assistant-item-title-item-1").click();
      const detail = page.getByTestId("inbox-assistant-item-detail-item-1");
      await expect(detail).toBeVisible();
      if (size === TABLET_WIDE) {
        const p = (await page.getByTestId("inbox-detail-panel").boundingBox())!;
        const list = (await page.getByTestId("inbox-list-column").boundingBox())!;
        expect(Math.abs(p.y - list.y)).toBeLessThanOrEqual(1);
        const header = (await page.getByTestId("inbox-new-reminder").boundingBox())!;
        expect(p.x + p.width, "ends at the page gutter").toBeLessThanOrEqual(header.x + header.width + 1);
        await expect(page.getByTestId("inbox-assistant-item-title-item-1")).toBeInViewport();
      } else {
        await expect(page.locator(".sw-sheet--bottom")).toBeVisible();
        await settled(page.locator(".sw-sheet--bottom"));
      }
      await shot(page, `${size.width}-detail`);
      await expectTouchClean(page, "detail");
      await page.keyboard.press("Escape");

      await page.getByTestId("inbox-card-q-a").getByTestId("inbox-row-title-q-a").click();
      await expect(page.getByTestId("inbox-detail-q-a")).toBeVisible();
      await expect(page.getByTestId("inbox-detail-q-a").getByText("Received")).toBeAttached();
      if (size !== TABLET_WIDE) await settled(page.locator(".sw-sheet--bottom"));
      else await expect(page.getByTestId("inbox-row-title-q-a"), "the open row stays in view").toBeInViewport();
      await shot(page, `${size.width}-detail-question`);
      await page.keyboard.press("Escape");

      await page.getByTestId("inbox-new-reminder").click();
      // A tablet held sideways gets the centred dialog; phone and upright tablet the sheet.
      const form = page.getByRole("dialog");
      await expect(form).toBeVisible();
      await expect(page.locator(".sw-sheet--bottom")).toHaveCount(size === TABLET_WIDE ? 0 : 1);
      await settled(form);
      await expectTouchClean(page, "new reminder");
      await shot(page, `${size.width}-newreminder`);
    });
  });
}

test.describe("inbox on a phone held sideways", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test("opens details as a sheet, not beside the list", async ({ page }) => {
    await mockInbox(page);
    await open(page);
    await page.getByTestId("inbox-assistant-item-title-item-1").click();
    await expect(page.locator(".sw-sheet--bottom").getByTestId("inbox-assistant-item-detail-item-1")).toBeVisible();
    await expect(page.getByTestId("inbox-detail-panel")).toHaveCount(0);
  });
});

test.describe("inbox on a tablet that is turned", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true });

  test("keeps the open entry and the half-typed decline reason", async ({ page }) => {
    await mockInbox(page);
    await open(page);
    const base = "inbox-assistant-item-detail-actions-item-1";
    await page.getByTestId("inbox-assistant-item-title-item-1").click();
    await page.getByTestId(`${base}-decline`).click();
    await page.getByTestId(`${base}-decline-reason`).fill("The version number is wrong");
    await page.setViewportSize(TABLET_WIDE);
    await expect(page.getByTestId(`${base}-decline-reason`)).toHaveValue("The version number is wrong");
    await expect(page.getByTestId("inbox-detail-panel").getByTestId("inbox-assistant-item-detail-item-1")).toBeVisible();
    await page.setViewportSize(TABLET);
    await expect(page.getByTestId(`${base}-decline-reason`)).toHaveValue("The version number is wrong");
  });
});
