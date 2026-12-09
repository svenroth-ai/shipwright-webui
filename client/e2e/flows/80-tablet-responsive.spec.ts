/*
 * Spec 80 — Tablet responsive view (≤1023px).
 * iterate-2026-06-14-tablet-responsive-view, probes P1 / P1b / P3.
 *
 * Verifies, in a real browser at tablet + desktop viewports:
 *   - No horizontal PAGE overflow on the daily-driver routes (P1).
 *   - Sidebar rails across the whole compact band, not just phones (AC-2).
 *   - Board columns become a flush, internally-scrollable swipe carousel at
 *     tablet (justify-start) at ≥1024px (P3).
 *   - Task detail shows the tablet columns in landscape (an upright tablet has
 *     the four task tabs, spec 117), and the embedded terminal survives a live
 *     breakpoint crossing (P1b).
 *
 * iterate-2026-09-06-tablet-ipad-ux-pass added the tablet-width task-title
 * truncation case below (AC-2/AC-4): a long title single-line-truncates
 * instead of wrapping unbounded, with a tap-to-expand popover. The desktop
 * (native tooltip) and 1024px-boundary title cases, plus the desktop
 * non-regression checks, live in 80b-tablet-responsive-desktop.spec.ts —
 * split out to keep this file under the bloat ceiling; both files assert
 * against the SAME breakpoint contract (useIsCompactViewport,
 * COMPACT_MEDIA_QUERY).
 *
 * Component-level coverage (PaneTabBar mount-preservation, hook reactivity,
 * sidebar threshold) lives in the vitest specs; this proves the real CSS +
 * router + breakpoints behave at actual viewport sizes.
 */

import { test, expect, type Page } from "@playwright/test";
import { createTask, cleanupTask, makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";
import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";

const TABLET = { width: 820, height: 1180 }; // iPad portrait — compact band
const DESKTOP = { width: 1280, height: 800 }; // full desktop
const LANDSCAPE = { width: 960, height: 700 }; // compact band with columns

// Long enough that, unbounded, it would wrap across many lines at every
// viewport tested below (mirrors the AC-4b live-browser finding: 5 full
// lines before Grade/Tests/Serves even appeared).
const LONG_TITLE =
  "This is a deliberately very long task title used to prove single-line " +
  "truncation instead of unbounded wrapping across the header at tablet " +
  "and desktop widths on the iPad UX pass";
// A generous single-line ceiling. The tablet/phone variant additionally
// carries `min-h-11` (a 44px tap target) which floors a single truncated
// line right at 44px; wrapped across even 2 lines it would clear ~70px.
const SINGLE_LINE_HEIGHT_CEILING = 60;

async function pageOverflowPx(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });
}

// @covers FR-01.38
test.describe("Tablet responsive — compact (≤1023px)", () => {
  test.use({ viewport: TABLET });

  // A00 — board/list assertions need a project WITH a task; they used to pass
  // only when an earlier spec happened to leave one behind.
  let board: BoardFixture | undefined;
  test.beforeEach(async ({ page, request }) => {
    board = await seedBoard(page, request, "80-tablet-responsive");
  });
  test.afterEach(async ({ request }) => {
    await cleanupBoard(request, board);
    board = undefined;
  });

  for (const path of ["/", "/projects", "/inbox", "/triage", "/settings", "/diagnostics"]) {
    test(`no horizontal page overflow at ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      // ≤1px tolerance for sub-pixel rounding.
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
    });
  }

  test("sidebar rails across the tablet band (expand affordance shown)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /expand sidebar/i })).toBeVisible();
  });

  test("board fits all three lanes at tablet width — no right cut-off (AC-7)", async ({ page }) => {
    // iterate-2026-06-15 AC-7: the 768–1023px band switched from a 360px-fixed
    // swipe carousel to flexible lanes (basis-0 grow, min-200) so all three
    // lanes are visible at once. justify stays flex-start (lanes grow to fill;
    // justify-between is desktop-only).
    await page.goto("/");
    const cols = page.getByTestId("task-board-columns");
    await expect(cols).toBeVisible();
    expect(await cols.evaluate((el) => getComputedStyle(el).justifyContent)).toBe("flex-start");
    // Lanes now fit — the container does NOT overflow horizontally (≤1px round).
    expect(await cols.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    // …and the page stays un-widened.
    expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
  });

  test("task detail shows the tablet columns; the terminal pane survives opening the side panel", async ({
    page,
    request,
  }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "tablet-detail-smoke");
    try {
      await page.setViewportSize(LANDSCAPE);
      await page.goto(`/tasks/${taskId}`);
      await expect(page.getByTestId("task-detail-page")).toBeVisible();
      await expect(page.getByTestId("viewer-toggle")).toBeVisible();
      // No file column here (the files are a tab of the side panel).
      await expect(page.getByTestId("splitter-left")).toBeHidden();
      // All three pane containers stay mounted (forceMount-equivalent).
      await expect(page.getByTestId("pane-left")).toHaveCount(1);
      await expect(page.getByTestId("pane-center")).toHaveCount(1);
      await expect(page.getByTestId("pane-right")).toHaveCount(1);
      // Open and close the side panel: same mounted center subtree.
      await page.getByTestId("viewer-toggle").click();
      await page.getByTestId("viewer-toggle").click();
      await expect(page.getByTestId("pane-center")).toHaveCount(1);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  test("opening and closing the tablet side panel does NOT corrupt the saved desktop pane widths (code-review HIGH)", async ({
    page,
    request,
  }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "tablet-width-guard");
    try {
      await page.setViewportSize(LANDSCAPE);
      await page.goto(`/tasks/${taskId}`);
      await expect(page.getByTestId("viewer-toggle")).toBeVisible();
      const readWidths = () =>
        page.evaluate(() => [
          localStorage.getItem("webui.taskDetail.leftWidth"),
          localStorage.getItem("webui.taskDetail.rightWidth"),
        ]);
      // Tablet sizing fires onResize; the persist path MUST be gated.
      await page.getByTestId("viewer-toggle").click();
      await page.getByTestId("viewer-toggle").click();
      await page.waitForTimeout(400); // > the layout-hook debounce
      // Post-fix the ONLY writer is the layout hook's own default persist
      // (leftWidth 248 / rightWidth 400). Pre-fix, the ungated drag handlers
      // leaked clamped compact values (~180 / ~320) here — which these
      // assertions reject. (null = not-yet-persisted is also acceptable.)
      const [left, right] = await readWidths();
      expect(left === null || left === "248").toBe(true);
      expect(right === null || right === "400").toBe(true);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  test("list view fits at tablet width (no page overflow; Commit column kept from md)", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("view-toggle-list").click();
    await expect(page.getByTestId("task-list-header-state")).toBeVisible();
    // FR-01.38 / #709: the board list keeps the Commit column from the md
    // breakpoint (768px) up, so it is visible at 820px - the guarantee that
    // remains here is that the wider table still does not overflow the page.
    await expect(page.getByTestId("task-list-header-commit")).toBeVisible();
    expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
  });

  test("sidebar collapse is bidirectional — expand then collapse back to the rail (AC-1)", async ({ page }) => {
    // iterate-2026-06-14-tablet-view-polish AC-1: the reported "Menu kann man
    // nicht collapsen" — once expanded there was no way back to the rail.
    await page.goto("/");
    const aside = page.getByTestId("sidebar-inline");
    const railed = (await aside.boundingBox())!.width; // ~60px rail
    // Expand → a collapse affordance must appear.
    await page.getByRole("button", { name: /expand sidebar/i }).click();
    await expect(page.getByRole("button", { name: /collapse sidebar/i })).toBeVisible();
    await page.waitForTimeout(250); // width transition is 200ms
    const expanded = (await aside.boundingBox())!.width; // ~200px
    expect(expanded).toBeGreaterThan(railed);
    // Collapse back to the rail (the actual bug fix).
    await page.getByRole("button", { name: /collapse sidebar/i }).click();
    await expect(page.getByRole("button", { name: /expand sidebar/i })).toBeVisible();
    await page.waitForTimeout(250);
    expect((await aside.boundingBox())!.width).toBeLessThan(expanded);
  });

  test("all three lanes are visible WITHOUT scrolling at tablet width (AC-7)", async ({ page }) => {
    // iterate-2026-06-15 AC-7 (supersedes the carousel-reveal test): with the
    // flexible-lane layout the Done column is fully in view with no scroll —
    // `ratio: 1` proves each lane is revealed in full, not hard-clipped.
    await page.goto("/");
    await expect(page.getByTestId("column-draft")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("column-in-progress")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("column-done")).toBeInViewport({ ratio: 1 });
  });

  test("projects gallery reflows to fit the tablet band → no horizontal scroll (AC-5, A15)", async ({ page, request }) => {
    // A15 replaced the table with a `.log-gallery` grid (auto-fill,
    // minmax(330px, 1fr)) — it reflows to fewer columns rather than overflowing.
    // Seed a task so a (synthesized) project card exists for the gallery to render.
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "tablet-projects-ac5");
    try {
      await page.goto("/projects");
      await expect(page.getByTestId("projects-gallery")).toBeVisible();
      // The gallery itself never overflows its column horizontally.
      const gallery = page.getByTestId("projects-gallery");
      expect(
        await gallery.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      // And the page as a whole has no horizontal overflow at tablet width.
      expect(await pageOverflowPx(page)).toBeLessThanOrEqual(1);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  test("list view: Title is the widest column at tablet width (AC-4)", async ({ page }) => {
    // AC-4: the greedy `w-full` Title column must dominate the nowrap content
    // columns at small resolutions (previously crushed by `max-w-0` alone).
    await page.goto("/");
    await page.getByTestId("view-toggle-list").click();
    const title = page.getByTestId("task-list-header-title");
    await expect(title).toBeVisible();
    const t = (await title.boundingBox())!.width;
    const state = (await page.getByTestId("task-list-header-state").boundingBox())!.width;
    const updated = (await page.getByTestId("task-list-header-updated").boundingBox())!.width;
    expect(t).toBeGreaterThan(state);
    expect(t).toBeGreaterThan(updated);
  });

  test("a long task title truncates to one line and tap reveals the full title (AC-2/AC-4)", async ({
    page,
    request,
  }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, LONG_TITLE);
    try {
      await page.goto(`/tasks/${taskId}`);
      const display = page.getByTestId("task-title-display");
      await expect(display).toBeVisible();
      await expect(display).toContainText(LONG_TITLE.slice(0, 20));

      // Single-line box, not wrapped across the long title.
      const box = (await display.boundingBox())!;
      expect(box.height).toBeLessThan(SINGLE_LINE_HEIGHT_CEILING);
      // The truncated span genuinely overflows its own box horizontally —
      // proving the full title didn't just happen to fit.
      const span = display.locator("span").first();
      expect(
        await span.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeGreaterThan(0);

      // Tap-to-expand: a popover reveals the untruncated title.
      await display.click();
      const popover = page.getByTestId("task-title-popover");
      await expect(popover).toBeVisible();
      await expect(popover).toContainText(LONG_TITLE);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });
});

// @covers FR-01.38
test.describe("Terminal survives a breakpoint crossing (P1b — C1 guard)", () => {
  test.use({ viewport: TABLET });

  test("the embedded terminal element is NOT remounted when the viewport crosses 1024px both ways", async ({
    page,
    request,
  }) => {
    const cwd = await makeTaskCwd();
    const taskId = await createTask(request, cwd, "p1b-terminal-survival");
    try {
      await page.goto(`/tasks/${taskId}`);
      // forceMount keeps the terminal in the DOM regardless of the active tab.
      const term = page.getByTestId("embedded-terminal");
      await expect(term).toHaveCount(1);
      const handle = await term.elementHandle();
      // Cross to desktop (3-pane) and back to tablet (compact tabs).
      await page.setViewportSize(DESKTOP);
      await page.waitForTimeout(300);
      await page.setViewportSize(TABLET);
      await page.waitForTimeout(300);
      // Same DOM node ⇒ React never unmounted the subtree ⇒ WS/scrollback intact.
      expect(await handle!.evaluate((el) => el.isConnected)).toBe(true);
    } finally {
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });
});
