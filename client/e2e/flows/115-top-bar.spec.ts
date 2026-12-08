/*
 * Spec 115 — nothing white above the app (FR-01.38, iterate-2026-12-07-0-top-bar).
 *
 * Chromium has no status bar, so the white line itself is only visible on a
 * device. Proven here: with a top safe area the title bar's colour fills it and
 * nothing sits inside it, the page behind the app (what iOS tints the status bar
 * with) has that colour on touch, and the desktop is as before.
 *
 * env() cannot be forced from a test: the app reads the inset through --safe-t
 * and the test overrides exactly that.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";

const INSET = 47;
const TITLE_BAR = "rgb(35, 38, 44)";
const PAGE_LIGHT = "rgb(250, 250, 249)";

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "115-top-bar");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

async function emulateTopInset(page: Page): Promise<void> {
  await page.addInitScript((inset) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `:root{--safe-t:${inset}px!important}`;
      document.head.appendChild(style);
    });
  }, INSET);
}

/** Distinct colours actually painted in the top `INSET` pixels. */
async function stripColours(page: Page): Promise<string[]> {
  const width = page.viewportSize()!.width;
  const png = await page.screenshot({ clip: { x: 0, y: 0, width, height: INSET }, scale: "css" });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const seen = new Set<string>();
    for (let i = 0; i < pixels.length; i += 4) seen.add(`rgb(${pixels[i]}, ${pixels[i + 1]}, ${pixels[i + 2]})`);
    return [...seen];
  }, png.toString("base64"));
}

const rootColours = (page: Page) =>
  page.evaluate(() => [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor));

const topOf = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!.y;

for (const viewport of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
]) {
  test.describe(`touch ${viewport.width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    test(`${viewport.width}: the title bar's colour reaches the top edge and nothing sits above it`, async ({ page }) => {
      await emulateTopInset(page);
      for (const url of ["/", "/inbox", "/triage", "/projects", "/settings", `/tasks/${board!.task.taskId}`]) {
        await open(page, url);
        expect(await stripColours(page), url).toEqual([TITLE_BAR]);
        const bar = url.startsWith("/tasks/") ? ".mc-top" : ".page-head";
        await expect(page.locator(bar).first()).toHaveCSS("background-color", TITLE_BAR);
        expect(await topOf(page, bar), url).toBeCloseTo(INSET, 0);
        if (viewport.width >= 600) {
          expect(await topOf(page, '[data-testid="sidebar-inline"]'), url).toBeCloseTo(INSET, 0);
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
          url,
        ).toBeLessThanOrEqual(0);
      }
    });

    test(`${viewport.width}: the page behind the app has the title bar's colour`, async ({ page }) => {
      await open(page, "/");
      expect(await rootColours(page)).toEqual([TITLE_BAR, TITLE_BAR]);
      await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute(
        "content",
        "default",
      );
    });

    test(`${viewport.width}: typing in the terminal gives up the top inset on a phone only`, async ({ page }) => {
      await emulateTopInset(page);
      await open(page, "/settings");
      await page.evaluate(() => document.documentElement.setAttribute("data-kbd-terminal", ""));
      await expect(page.locator(".app-shell")).toHaveCSS(
        "padding-top",
        viewport.width < 600 ? "0px" : `${INSET}px`,
      );
    });
  });
}

test.describe("desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: false, viewport: { width: 1440, height: 900 } });

  test("is as before: light page, title bar and sidebar at the top edge", async ({ page }) => {
    await open(page, "/");
    expect((await rootColours(page))[1]).toBe(PAGE_LIGHT);
    expect(await topOf(page, ".page-head")).toBe(0);
    expect(await topOf(page, '[data-testid="sidebar-inline"]')).toBe(0);
    await expect(page.locator(".app-shell")).toHaveCSS("padding-top", "0px");
  });
});
