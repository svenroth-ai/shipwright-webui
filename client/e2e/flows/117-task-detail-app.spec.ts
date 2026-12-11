/*
 * Spec 117 — Task Detail on phone, tablet and desktop (FR-01.38, mobile-app
 * unit 3, iterate-2026-12-08-3-task-detail).
 *
 * Phone: Mission | Terminal | Files | Info in the dark title bar, the status on
 * the title row, the terminal socket survives every switch, the header menu is a
 * sheet, the terminal keys sit in two rows, a tapped file opens the viewer.
 * Upright tablet: the same layout at full width. Landscape tablet: columns with
 * the terminal at least 480px wide, Grade / Tests / Serves under the title.
 * Any width 600-1440: no clipped tab label, no sideways scrolling.
 * Ship's Log: an entry opens the task on Mission.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  cleanupProject,
  cleanupTaskCwd,
  seedProject,
  seedTask,
  setActiveProject,
  type SeededProject,
  type SeededTask,
} from "../helpers/fixtures";
import { flushPageEvents, watchForErrors } from "../helpers/page-errors";
import { measure } from "../helpers/touch-measure";

let project: SeededProject | undefined;
let task: SeededTask | undefined;

test.beforeEach(async ({ page, request }) => {
  project = await seedProject(request, { name: "117 task detail", adopted: true });
  task = await seedTask(request, {
    title: "117 task detail",
    projectId: project.projectId,
    cwd: project.path,
    files: { "notes.md": "# Notes\n\nA file to open.\n" },
  });
  await setActiveProject(page, project.projectId);
});
test.afterEach(async ({ request }) => {
  await cleanupTaskCwd(request, task);
  await cleanupProject(request, project);
  task = undefined;
  project = undefined;
});

function terminalSockets(page: Page) {
  const sockets: Array<{ closed: boolean }> = [];
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/api/terminal/")) return;
    const entry = { closed: false };
    ws.on("close", () => (entry.closed = true));
    sockets.push(entry);
  });
  return { sockets, open: () => sockets.filter((s) => !s.closed).length };
}

async function openTask(page: Page, query = ""): Promise<void> {
  await page.goto(`/tasks/${task!.taskId}${query}`);
  await expect(page.getByTestId("task-detail-page")).toBeVisible({ timeout: 30_000 });
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Tab labels cut off by their own button (any tab row of the task page). */
const clippedLabels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="task-detail-page"] :is([role="tab"], [role="radio"])')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > window.innerWidth + 0.5))
      .map((el) => el.textContent?.trim() ?? ""),
  );

test.describe("phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("Delete in the menu sheet asks first, also for a draft, and Cancel keeps the task", async ({ page, request }) => {
    await openTask(page);
    await expect(page.getByTestId("task-detail-state-dot")).toHaveAttribute("data-state", "draft");
    await page.getByTestId("task-detail-menu-trigger").tap();
    await page.getByTestId("task-detail-menu-delete").tap();
    await expect(page.getByTestId("confirm-delete-dialog")).toBeVisible();
    await page.getByTestId("confirm-delete-cancel").tap();
    await expect(page.getByTestId("confirm-delete-dialog")).toHaveCount(0);
    await expect(page.getByTestId("task-detail-page")).toBeVisible();
    expect((await request.get(`/api/external/tasks/${task!.taskId}`)).status()).toBe(200);
  });

  test("four tabs switch without remounting the terminal", async ({ page }) => {
    const errors = watchForErrors(page);
    const ws = terminalSockets(page);
    await openTask(page);
    const tabs = page.getByTestId("phone-task-tabs").getByRole("radio");
    await expect(tabs).toHaveText(["Mission", "Terminal", "Files", "Info"]);
    await expect(page.getByTestId("pane-tab-terminal")).toHaveAttribute("aria-checked", "true");
    await expect.poll(ws.open, { timeout: 30_000 }).toBe(1);
    const count = ws.sockets.length;
    await page.locator(".xterm").first().evaluate((el) => el.setAttribute("data-same-node", "1"));

    for (const id of ["mission-tab-mission", "pane-tab-info", "pane-tab-left", "pane-tab-terminal"]) {
      await page.getByTestId(id).tap();
      await expect(page.getByTestId(id)).toHaveAttribute("aria-checked", "true");
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      expect(await clippedLabels(page)).toEqual([]);
    }
    await expect(page.locator('.xterm[data-same-node="1"]')).toBeVisible();
    expect(ws.sockets.length).toBe(count);
    expect(ws.open()).toBe(1);
    await flushPageEvents(page);
    // A task without a transcript answers 404 on its own reads; only crashes count.
    expect(errors.filter((e) => e.startsWith("pageerror"))).toEqual([]);
  });

  test("Mission is state, feed and agents with no sub-tabs; Info holds the lookups", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("mission-tab-mission").tap();
    await expect(page.getByTestId("mission-phone-state")).toBeVisible();
    await expect(page.getByTestId("mission-compact-tabs")).toHaveCount(0);
    expect(await measure(page, "smallText(12)")).toEqual([]);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);

    await page.getByTestId("pane-tab-info").tap();
    await expect(page.getByTestId("record-rail")).toBeVisible();
    await expect(page.getByTestId("mission-panel-info").getByTestId("mission-instruments")).toBeVisible();
    await expect(page.getByTestId("mission-open-ships-log")).toBeVisible();
    await expect(page.getByText("Environment", { exact: true })).toBeVisible();
    expect(await measure(page, "smallText(12)")).toEqual([]);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
  });

  test("one dark title bar: status on the title row, tabs directly under it", async ({ page }) => {
    await openTask(page);
    const title = (await page.getByTestId("task-detail-title-row").boundingBox())!;
    const badge = (await page.getByTestId("task-state-badge").boundingBox())!;
    expect(badge.y).toBeGreaterThanOrEqual(title.y - 1);
    expect(badge.y + badge.height).toBeLessThanOrEqual(title.y + title.height + 1);
    const header = (await page.getByTestId("task-detail-header").boundingBox())!;
    const tabs = (await page.getByTestId("phone-task-tabs").boundingBox())!;
    expect(Math.abs(tabs.y - (header.y + header.height))).toBeLessThanOrEqual(1);
    const ground = (id: string) => page.getByTestId(id).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await ground("phone-task-tabs")).toBe(await ground("task-detail-header"));
  });

  test("a tapped file opens the viewer, with a way back", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("pane-tab-left").tap();
    await page.getByTestId("folder-tree-row-notes.md").tap();
    await expect(page.getByTestId("viewer-back")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await page.getByTestId("viewer-back").tap();
    await expect(page.getByTestId("folder-tree-row-notes.md")).toBeVisible();
  });

  // @covers FR-01.38.AC15
  test("the header menu slides up and keeps its touch targets", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openTask(page);
    // Hold the real entrance at its first frame, then let it finish before measuring the visible targets.
    const hold = await page.addStyleTag({ content: '.sw-sheet--bottom[data-testid="task-detail-menu"] { animation-play-state: paused; }' });
    await page.getByTestId("task-detail-menu-trigger").tap();
    const menu = page.getByTestId("task-detail-menu");
    await expect(menu).toHaveClass(/sw-sheet--bottom/);
    await expect(menu).toHaveCSS("animation-name", "sw-sheet-up");
    expect(await menu.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(page.viewportSize()!.height - 1);
    await hold.evaluate((el) => { el.parentNode?.removeChild(el); });
    await expect(menu).toHaveCSS("transform", "none");
    await expect(page.getByTestId("task-detail-menu-move-project")).toBeVisible();
    await expect(page.getByTestId("task-detail-menu").locator(".sw-actions > button").last()).toHaveText("Delete task");
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
    await page.getByTestId("task-detail-menu-rename").tap();
    await expect(page.getByTestId("task-detail-menu")).toHaveCount(0);
    await expect(page.locator('[data-testid="task-detail-header"] input, .mc-top input')).toBeFocused();
  });

  test("the terminal keys sit in two rows with the same ten keys", async ({ page }) => {
    await openTask(page);
    const keys = page.locator(".term-keys button");
    await expect(keys).toHaveCount(10);
    const tops = await keys.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(2);
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("upright tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });

  test("820px gets the four tabs at full width, the icon rail and no side column", async ({ page }) => {
    const ws = terminalSockets(page);
    await openTask(page);
    await expect(page.getByTestId("phone-task-tabs").getByRole("radio")).toHaveText(["Mission", "Terminal", "Files", "Info"]);
    await expect(page.getByTestId("mission-tabrow")).toHaveCount(0);
    await expect(page.locator(".xterm").first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(ws.open, { timeout: 30_000 }).toBe(1);
    const main = await page.getByTestId("task-detail-page").evaluate((el) => el.getBoundingClientRect().width);
    expect(main).toBeLessThan(820); // the icon rail stays
    const width = () => page.getByTestId("pane-center").evaluate((el) => el.getBoundingClientRect().width);
    await expect.poll(width).toBeGreaterThanOrEqual(main - 2);
    await expect(page.getByTestId("viewer-toggle")).toHaveCount(0);
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
    expect(await measure(page, "smallText(12)")).toEqual([]);

    await page.getByTestId("task-detail-menu-trigger").tap();
    await expect(page.getByTestId("task-detail-menu")).toHaveClass(/sw-sheet--bottom/);
    await page.keyboard.press("Escape");

    // Turning the tablet switches to columns without a second terminal socket.
    const count = ws.sockets.length;
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(page.getByTestId("mission-tabrow")).toBeVisible();
    await expect.poll(width).toBeGreaterThanOrEqual(480);
    expect(ws.sockets.length).toBe(count);
  });
});

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
]) {
  test.describe(`tablet ${viewport.width}x${viewport.height}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ hasTouch: true, viewport });

    test(`${viewport.width}px: the terminal is at least 480px wide and the side panel is open`, async ({ page }) => {
      await openTask(page);
      await expect(page.locator(".xterm").first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("phone-task-tabs")).toHaveCount(0);
      const width = () => page.getByTestId("pane-center").evaluate((el) => el.getBoundingClientRect().width);
      await expect.poll(width).toBeGreaterThanOrEqual(480);
      await expect(page.getByTestId("ft-side-seg-info")).toBeVisible();
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      expect(await measure(page, "smallText(12)")).toEqual([]);
      const title = (await page.getByTestId("task-detail-title-row").boundingBox())!;
      const chips = (await page.getByTestId("mission-instruments").boundingBox())!;
      expect(chips.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      // The scrollback notice shows once the task has stored output: print first, then reattach.
      const printed = () => page.locator(".xterm-rows").first().innerText().then((text) => text.trim().length);
      await expect.poll(printed, { timeout: 30_000 }).toBeGreaterThan(0);
      await page.reload();
      const keys = page.locator(".term-keys button");
      await expect(keys).toHaveCount(10, { timeout: 30_000 });
      const rows = await keys.evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
      expect(rows).toBe(2);
      const notice = page.getByTestId("terminal-privacy-disclosure");
      await expect(notice).toBeVisible({ timeout: 30_000 });
      const keysTop = (await page.getByTestId("terminal-key-bar").boundingBox())!.y;
      const box = (await notice.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(keysTop);
    });
  });
}

test.describe("desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("keeps its two tabs, and file rows name the file on hover", async ({ page }) => {
    await openTask(page);
    await expect(page.getByTestId("mission-tab-files")).toBeVisible();
    await expect(page.getByTestId("phone-task-tabs")).toHaveCount(0);
    await expect(page.getByTestId("folder-tree-row-notes.md")).toHaveAttribute("title", "notes.md");
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
  });

  test("no tab label is clipped from 600 to 1440px", async ({ page }) => {
    await openTask(page);
    for (const width of [600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      // An upright narrow window has the four task tabs instead of the two.
      const upright = width < 900;
      await expect(page.getByTestId("phone-task-tabs")).toHaveCount(upright ? 1 : 0);
      for (const tab of [upright ? "pane-tab-terminal" : "mission-tab-files", "mission-tab-mission"]) {
        await page.getByTestId(tab).click();
        // The panel library applies a new column size a frame later: judge the settled layout.
        await expect
          .poll(async () => ({ clipped: await clippedLabels(page), overflow: Math.max(0, await noSidewaysScroll(page)) }), {
            message: `${width} ${tab}`,
            timeout: 5_000,
          })
          .toEqual({ clipped: [], overflow: 0 });
      }
    }
  });

  test("the task menu marks ordinary and destructive keyboard focus", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("task-detail-menu-trigger").press("ArrowDown");
    for (const id of ["rename", "delete"]) {
      if (id === "delete") await page.keyboard.press("End");
      const item = page.getByTestId(`task-detail-menu-${id}`);
      await expect(item).toBeFocused();
      await expect(item).toHaveCSS("outline", "rgb(14, 122, 107) solid 2px");
    }
  });
  test("a Ship's Log style link opens Mission without changing the saved tab", async ({ page }) => {
    await openTask(page, "?pane=mission");
    await expect(page.getByTestId("mission-tab-mission")).toHaveAttribute("aria-checked", "true");
    await expect(page).toHaveURL(new RegExp(`/tasks/${task!.taskId}$`));
    await openTask(page);
    await expect(page.getByTestId("mission-tab-files")).toHaveAttribute("aria-checked", "true");
  });
});
