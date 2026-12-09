/*
 * Spec 113 — mobile shell (FR-01.38, iterate-2026-12-07-mobile-shell).
 *
 * Phone: bottom tab bar, More page, content above the bar, sheets.
 * Tablet / touch: icon rail whose choice survives a navigation.
 * Desktop: sidebar, Org after Projects.
 * Title bar: header search in one place; no overlapping controls 600-1440px.
 * Terminal: xterm's hidden helper field is not inflated by the touch rules.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { watchForErrors } from "../helpers/page-errors";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const TABS: Array<[string, string]> = [
  ["board", "/"],
  ["inbox", "/inbox"],
  ["triage", "/triage"],
  ["projects", "/projects"],
  ["more", "/more"],
];

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "113-shell");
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

test.describe("phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("the tab bar navigates, marks the active tab and replaces the sidebar", async ({ page }) => {
    await open(page, "/");
    await expect(page.getByTestId("sidebar-inline")).toHaveCount(0);
    const bar = page.getByRole("navigation", { name: "Primary" });
    for (const [, url] of [...TABS.slice(1), TABS[0]]) {
      await bar.locator(`a[href="${url}"]`).click();
      await expect(page).toHaveURL((u) => u.pathname === url);
      await expect(bar.locator('[aria-current="page"]')).toHaveAttribute("href", url);
      await expect(bar).toBeVisible();
    }
  });

  test("More lists the remaining destinations and opens the command search", async ({ page }) => {
    await open(page, "/more");
    const more = page.getByTestId("more-page");
    await expect(more.getByRole("link", { name: "Diagnostics" })).toBeVisible();
    await expect(more.getByRole("link", { name: "Settings" })).toBeVisible();
    await more.getByRole("button", { name: "Search and commands" }).click();
    await expect(page.getByTestId("command-palette")).toHaveClass(/sw-sheet--bottom/);
    await expect(page.getByTestId("command-palette-input")).toBeFocused();
  });

  test("the end of every tab screen scrolls fully above the bar", async ({ page }) => {
    const offenders: string[] = [];
    for (const [name, url] of TABS) {
      await open(page, url);
      offenders.push(
        ...(await page.evaluate((screen) => {
          const barTop = document.querySelector('[data-testid="tab-bar"]')!.getBoundingClientRect().top;
          const shell = document.querySelector<HTMLElement>('[data-testid="main-scroll-container"]')!;
          const out: string[] = [];
          // the shell box clips every page, so it must end where the bar starts
          if (shell.getBoundingClientRect().bottom > barTop + 0.5) out.push(`${screen}: page area reaches under the bar`);
          const scrollers = [shell, ...shell.querySelectorAll<HTMLElement>("*")].filter((el) =>
            /(auto|scroll)/.test(getComputedStyle(el).overflowY),
          );
          if (scrollers.length === 0) out.push(`${screen}: no scroller found`);
          for (const s of scrollers) {
            s.scrollTop = s.scrollHeight;
            const last = [...s.children].filter((c) => c.getBoundingClientRect().height > 0).pop();
            const bottom = last?.getBoundingClientRect().bottom ?? 0;
            if (bottom > barTop + 0.5) out.push(`${screen}: last element ends at ${bottom}, bar starts at ${barTop}`);
          }
          return out;
        }, name)),
      );
    }
    expect(offenders).toEqual([]);
  });

  test("one swipe down closes the command search", async ({ page }) => {
    await open(page, "/more");
    await page.getByRole("button", { name: "Search and commands" }).click();
    const palette = page.getByTestId("command-palette");
    await palette.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const handle = (await page.getByTestId("sheet-drag-handle").boundingBox())!;
    await page.mouse.move(handle.x + 40, handle.y + 12);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, handle.y + 130, { steps: 8 });
    await page.mouse.up();
    await expect(palette).toHaveCount(0);
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("a card's actions are a bottom sheet: page behind inert, Escape and swipe down close", async ({ page }) => {
    await open(page, "/");
    const trigger = page.getByTestId(`task-card-menu-${board!.task.taskId}`);
    const sheet = page.getByTestId("task-card-action-sheet");

    await trigger.click();
    await expect(sheet).toHaveClass(/sw-sheet--bottom/);
    expect(
      await page.evaluate(() => {
        const tab = document.querySelector('[data-testid="tab-bar"] a[href="/inbox"]')!.getBoundingClientRect();
        const hit = document.elementFromPoint(tab.x + tab.width / 2, tab.y + tab.height / 2);
        return { reachable: !!hit?.closest('[data-testid="tab-bar"]'), pointer: getComputedStyle(document.body).pointerEvents };
      }),
    ).toEqual({ reachable: false, pointer: "none" });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL((u) => u.pathname === "/");

    await trigger.click();
    await page.waitForTimeout(300);
    const handle = (await page.getByTestId("sheet-drag-handle").boundingBox())!;
    await page.mouse.move(handle.x + 40, handle.y + 12);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, handle.y + 220, { steps: 8 });
    await page.mouse.up();
    await expect(sheet).toHaveCount(0);
  });

  test("shell elements keep 12px text, 16px fields and 44px targets", async ({ page }) => {
    for (const url of ["/", "/more", "/triage"]) {
      await open(page, url);
      if (url !== "/more") {
        await page.getByTestId(url === "/" ? "board-search-input-toggle" : "triage-search-toggle").click();
      }
      expect(await measure(page, "smallText(12)"), url).toEqual([]);
      expect(await measure(page, "smallFields(16)"), url).toEqual([]);
      expect(await measure(page, "smallTargets(44)"), url).toEqual([]);
    }
  });
});

test.describe("tablet", { tag: ["@FR-01.38"] }, () => {
  for (const viewport of [
    { width: 820, height: 1180 },
    { width: 1180, height: 820 },
    { width: 1440, height: 900 },
  ]) {
    test.describe(`${viewport.width}x${viewport.height} touch`, () => {
      test.use({ hasTouch: true, isMobile: true, viewport });

      test(`at ${viewport.width}px starts as a rail and remembers the opened sidebar for the session`, async ({ page }) => {
        await open(page, "/");
        const nav = page.getByTestId("sidebar-inline");
        const width = async () => (await nav.boundingBox())!.width;
        await expect(page.getByTestId("tab-bar")).toHaveCount(0);
        // unit 14: a touch rail names its entries, so it is 88px, not 60px
        expect(await width()).toBeLessThan(96);
        await nav.getByRole("button", { name: /expand/i }).click();
        await expect.poll(width).toBeGreaterThan(180);
        await nav.getByRole("link", { name: "Projects" }).click();
        await expect(page).toHaveURL(/\/projects$/);
        await expect.poll(width).toBeGreaterThan(180);
      });
    });
  }
});

test.describe("desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("the sidebar is open and Org, when shown, follows Projects", async ({ page }) => {
    await open(page, "/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    expect((await page.getByTestId("sidebar-inline").boundingBox())!.width).toBeGreaterThan(180);
    const hrefs = await nav.locator("a").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
    if (hrefs.includes("/org")) expect(hrefs[hrefs.indexOf("/projects") + 1]).toBe("/org");
  });
});

test.describe("title bar", { tag: ["@FR-01.38"] }, () => {
  for (const width of [390, 820, 1440]) {
    test(`search sits in the same place on Board and Triage at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const places: Array<{ x: number; y: number; right: number }> = [];
      for (const [url, id] of [["/", "board-search-input"], ["/triage", "triage-search"]]) {
        await open(page, url);
        const toggle = page.getByTestId(`${id}-toggle`);
        const box = (await toggle.boundingBox())!;
        places.push({ x: Math.round(box.x), y: Math.round(box.y), right: Math.round(box.x + box.width) });
        await toggle.click();
        await expect(page.getByTestId(id)).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId(id)).toHaveCount(0);
        await expect(toggle).toBeFocused();
      }
      // unit 14: the phone board header is name, search, plus, so there the
      // magnifier sits left of the board's plus, and left of Triage's filter.
      if (width < 600) {
        expect(places[0]!.y).toBe(places[1]!.y);
        // Triage has the same order: its magnifier sits before its filter button.
        expect(Math.abs(places[0]!.right - places[1]!.right)).toBeLessThanOrEqual(8);
        expect(width - places[1]!.right).toBeGreaterThan(20);
      } else expect(places[0]).toEqual(places[1]);
    });
  }

  for (const width of [1440, 1000, 700]) {
    test(`the board filters stay on screen while a search is active at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "/");
      await page.getByTestId("board-search-input-toggle").click();
      await page.getByTestId("board-search-input").fill("shell");
      await expect(page.getByTestId("view-toggle-list")).toBeVisible();
      await expect(page.getByTestId("board-filter-menu-trigger").or(page.getByTestId("board-filter-status")).first()).toBeVisible();
      expect(await measure(page, "overlappingControls()")).toEqual([]);
      expect((await page.getByTestId("board-search-input").boundingBox())!.width).toBeGreaterThan(120);
    });
  }

  test("board controls never overlap or leave the bar from 600 to 1440px", async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchForErrors(page);
    await page.setViewportSize({ width: 600, height: 900 });
    await open(page, "/");
    await expect(page.getByTestId("task-board-header")).toBeVisible();
    const offenders: string[] = [];
    for (let width = 600; width <= 1440; width += 20) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      offenders.push(...(await measure(page, "overlappingControls()")).map((o) => `${width}: ${o}`));
      const spill = await page.evaluate(() => {
        const inner = document.querySelector(".page-head .inner")!;
        return inner.scrollWidth - inner.clientWidth;
      });
      if (spill > 1) offenders.push(`${width}: title bar overflows by ${spill}px`);
    }
    expect(offenders).toEqual([]);
    // measuring while resizing must not surface as an error in the browser
    expect(errors.filter((e) => e.includes("ResizeObserver"))).toEqual([]);
  });
});

test.describe("terminal helper field", { tag: ["@FR-01.38"] }, () => {
  test("has the same box with and without touch", async ({ browser, baseURL }) => {
    const boxes: unknown[] = [];
    for (const hasTouch of [false, true]) {
      const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, hasTouch, isMobile: hasTouch });
      const page = await context.newPage();
      await page.goto(`/tasks/${board!.task.taskId}`);
      const tab = page.getByTestId("pane-tab-terminal");
      if (await tab.count()) await tab.click();
      const helper = page.locator(".xterm-helper-textarea").first();
      await expect(helper).toBeAttached({ timeout: 20_000 });
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(hasTouch);
      boxes.push(
        await helper.evaluate((el) => {
          // xterm writes a cell-sized inline box once its cursor moves; take that
          // away so only the stylesheets (where the touch rules live) are compared.
          el.removeAttribute("style");
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return { minWidth: s.minWidth, minHeight: s.minHeight, width: Math.round(r.width), height: Math.round(r.height) };
        }),
      );
      await context.close();
    }
    expect(boxes[1]).toEqual(boxes[0]);
  });
});
