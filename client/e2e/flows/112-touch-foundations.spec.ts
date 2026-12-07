/*
 * Spec 112 — touch foundations (FR-01.38, iterate-2026-12-07-touch-foundations).
 *
 * Phone with touch: fields >= 16px, text >= 12px, hit areas >= 44px.
 * Desktop with a mouse: text >= 12px, field sizes unchanged.
 * Phone landscape with 47px side insets: nothing inside the insets.
 * Board / Inbox / Triage: translucent scrollbars on a transparent track.
 */
import { test, expect, type Page } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const DESKTOP = { width: 1440, height: 900 };

function screens(board: BoardFixture): Array<[string, string]> {
  return [
    ["Board", "/"],
    ["Task detail", `/tasks/${board.task.taskId}`],
    ["Inbox", "/inbox"],
    ["Triage", "/triage"],
    ["Projects", "/projects"],
    ["Ship's Log", `/projects/${board.project.projectId}/log`],
    ["Org", "/org"],
    ["Settings", "/settings"],
    ["Diagnostics", "/diagnostics"],
  ];
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
}

/** Visit every screen, collect offenders, assert once with the whole list. */
async function sweep(
  page: Page,
  board: BoardFixture,
  check: () => Promise<string[]>,
): Promise<void> {
  const offenders: string[] = [];
  for (const [name, url] of screens(board)) {
    await open(page, url);
    offenders.push(...(await check()).map((o) => `${name}: ${o}`));
  }
  expect([...new Set(offenders)], offenders.join("\n")).toEqual([]);
}

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "112-touch");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

test.describe("phone with touch", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });
  test.setTimeout(180_000);

  /* without this the touch checks could pass against mouse styling */
  test.beforeEach(async ({ page }) => {
    await open(page, "/");
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
  });

  test("fields are at least 16px", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "smallFields(16)"));
  });

  test("text is at least 12px on a phone", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "smallText(12)"));
  });

  test("title bar controls do not overlap on a phone", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "overlappingControls()"));
  });

  test("entries of an open card menu do not take taps from each other", async ({ page }) => {
    await open(page, "/");
    await page.locator('[data-testid^="task-card-menu"]').first().click();
    const items = page.getByTestId("task-card-action-sheet").locator("button.sw-action");
    await expect(items.first()).toBeVisible();
    // The sheet slides up and scrolls: let it settle, then bring each entry into view.
    await page.getByTestId("task-card-action-sheet").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const bad = await items.evaluateAll((els) =>
      els.flatMap((el) => {
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        /* top, middle and bottom edge of the entry must all belong to it */
        return [r.top + 2, r.top + r.height / 2, r.bottom - 2]
          .filter((y) => !el.contains(document.elementFromPoint(r.left + r.width / 2, y)))
          .map((y) => `${el.textContent} @${Math.round(y - r.top)}`)
          .concat(r.height < 44 ? [`${el.textContent} height ${r.height}`] : []);
      }),
    );
    expect(bad).toEqual([]);
  });

  test("stacked buttons in a popover do not take taps from each other", async ({ page }) => {
    await open(page, "/");
    /* the shape of the triage snooze menu: plain buttons in a Radix popover */
    const bad = await page.evaluate(() => {
      const wrap = document.createElement("div");
      wrap.setAttribute("data-radix-popper-content-wrapper", "");
      wrap.style.cssText = "position:fixed;top:100px;left:20px;z-index:9999;display:flex;flex-direction:column";
      for (const name of ["Tomorrow", "In 1 week"]) {
        const b = document.createElement("button");
        b.textContent = name;
        b.style.cssText = "padding:6px 8px;font-size:14px";
        wrap.append(b);
      }
      document.body.append(wrap);
      const out = [...wrap.children].flatMap((el) => {
        const r = el.getBoundingClientRect();
        return [r.top + 2, r.bottom - 2]
          .filter((y) => document.elementFromPoint(r.left + r.width / 2, y) !== el)
          .map(() => el.textContent)
          .concat(r.height < 44 ? [`${el.textContent} height ${r.height}`] : []);
      });
      wrap.remove();
      return out;
    });
    expect(bad).toEqual([]);
  });

  test("hit areas are at least 44x44", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "smallTargets(44)"));
  });
});

test.describe("desktop with a mouse", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });
  test.setTimeout(180_000);

  test("text is at least 12px with a mouse", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "smallText(12)"));
  });

  /* before the change no field was 16px or larger on these screens, and the
     Settings fields were all 14px */
  test("field sizes stay as they were", async ({ page }) => {
    await sweep(page, board!, async () =>
      (await measure<number[]>(page, "fieldSizes()")).filter((s) => s >= 16).map(String),
    );
    await open(page, "/settings");
    const settings = await measure<number[]>(page, "fieldSizes()");
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.every((size) => size === 14), String(settings)).toBe(true);
  });

  for (const [name, url] of [["Board", "/"], ["Inbox", "/inbox"], ["Triage", "/triage"]]) {
    test(`${name} scrollbars are translucent on a transparent track`, async ({ page }) => {
      await open(page, url);
      const result = await measure<{ count: number; bad: string[] }>(page, "opaqueScrollbars()");
      expect(result.count).toBeGreaterThan(0);
      expect(result.bad).toEqual([]);
      /* the named list or column uses the thumb for dark surfaces */
      const dark = page.locator("main .sb-on-dark").first();
      await expect(dark).toHaveCSS("scrollbar-color", "rgba(255, 255, 255, 0.32) rgba(0, 0, 0, 0)");
      await expect(dark).toHaveCSS("scrollbar-width", "thin");
    });
  }
});

test.describe("phone landscape with side insets", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: LANDSCAPE });
  test.setTimeout(180_000);

  /* env() cannot be forced from a test, so the app reads the insets through
     --safe-l / --safe-r and the test overrides exactly those two. */
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = ":root{--safe-l:47px!important;--safe-r:47px!important}";
        document.head.appendChild(style);
      });
    });
  });

  test("no control or text lies inside the insets", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "insideInsets(47)"));
  });

  test("title bar controls do not overlap in phone landscape", async ({ page }) => {
    await sweep(page, board!, () => measure(page, "overlappingControls()"));
  });

  test("an open dialog stays clear of the insets", async ({ page }) => {
    await open(page, "/inbox");
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await measure(page, "insideInsets(47)")).toEqual([]);
  });
});
