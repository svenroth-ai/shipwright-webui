import { expect } from "@playwright/test";

import { DESKTOP, expectLanesRemembered, expectTouchClean, open, settled, TABLET, test } from "../helpers/board-device-fixture";
import { apiUrl } from "../helpers/env";

test.describe("board on a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("keeps the three columns, with lanes that collapse and a narrow bottom gap", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("column-draft")).toBeVisible();
    await expect(page.getByTestId("column-done")).toBeAttached();
    await expectTouchClean(page);
    const gap = await page.evaluate(
      // A portrait tablet's pager fills the end of the board; it is not a blank gap.
      () => innerHeight - (document.querySelector('[data-testid="board-column-pages"]') ??
        document.querySelector('[data-testid="column-draft"]'))!.getBoundingClientRect().bottom,
    );
    expect(gap).toBeLessThanOrEqual(12);
    await expectLanesRemembered(page);
  });

  test("the card menu has equal 44px rows with centred labels", async ({ page, board }) => {
    await open(page);
    await page.getByTestId(`task-card-menu-${board.task.taskId}`).click();
    const menu = page.getByRole("menu");
    await settled(menu);
    const rows = await menu.getByRole("menuitem").evaluateAll((items) =>
      items.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = el.getBoundingClientRect();
        const text = range.getBoundingClientRect();
        return {
          height: Math.round(box.height),
          offCentre: Math.abs(text.top + text.height / 2 - (box.top + box.height / 2)),
          top: box.top,
          bottom: box.bottom,
        };
      }),
    );
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.map((r) => r.height)).toEqual(rows.map(() => 44));
    for (const r of rows) expect(r.offCentre).toBeLessThanOrEqual(2);
    const gaps = rows.slice(1).map((r, i) => Math.round(r.top - rows[i]!.bottom));
    const ordinaryGaps = gaps.slice(0, -1);
    expect(new Set(ordinaryGaps).size, `action gaps ${ordinaryGaps.join(",")}`).toBe(1);
    const separator = menu.getByRole("separator");
    await expect(separator).toHaveCount(1);
    const destructive = menu.getByRole("menuitem").last();
    await expect(destructive).toHaveAttribute("data-testid", `task-card-delete-${board.task.taskId}`);
    await expect(destructive).toHaveText("Delete (remove from board)");
    const line = (await separator.boundingBox())!;
    expect(line.y).toBeGreaterThanOrEqual(rows.at(-2)!.bottom);
    expect(line.y + line.height).toBeLessThanOrEqual(rows.at(-1)!.top);
    expect(gaps.at(-1)).toBeGreaterThan(ordinaryGaps[0]!);
  });

  test("a long card title is shown in full in the three columns", async ({ page, request, board }) => {
    const { taskId } = board.task;
    const title = "Rewrite the onboarding checklist so that every long step name stays readable in a narrow column";
    expect((await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { title } })).ok()).toBe(true);
    await open(page);
    // Three columns share the width from 900px up; there the title is not clamped (the narrower touch band pages instead).
    await page.setViewportSize({ width: 1180, height: 820 });
    const text = page.getByTestId(`task-card-${taskId}`).locator(".task-card-title");
    await expect(text).toHaveText(title);
    await expect(page.getByTestId("column-draft")).toBeVisible();
    await expect(page.getByTestId("column-in-progress")).toBeVisible();
    await expect(page.getByTestId("column-done")).toBeInViewport();
    await expect(text).toHaveCSS("-webkit-line-clamp", "none");
    expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  });

  test("a long card title is cut after three lines in the paged narrow touch columns", async ({ page, request, board }) => {
    const { taskId } = board.task;
    const title = "Rewrite the onboarding checklist so that every long step name stays readable in a narrow column";
    expect((await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { title } })).ok()).toBe(true);
    await open(page);
    const text = page.getByTestId(`task-card-${taskId}`).locator(".task-card-title");
    await expect(text).toHaveText(title);
    await expect(text).toHaveCSS("-webkit-line-clamp", "3");
    expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await expect(page.getByTestId("column-draft")).toBeVisible();
    await expect(page.getByTestId("column-done")).toBeInViewport();
  });

  test("the Undo toast starts right of the icon rail and the focus ring in a dialog is teal", async ({ page, board }) => {
    const { taskId } = board.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-trigger-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).press("Enter");
    const toast = (await page.getByTestId("undo-toast").boundingBox())!;
    const rail = (await page.getByTestId("sidebar-inline").boundingBox())!;
    expect(toast.x).toBeGreaterThanOrEqual(rail.x + rail.width);
    // the card's ⋯ stays dark on its white card
    const dots = page.getByTestId(`task-card-menu-${taskId}`).locator("svg");
    expect(await dots.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(121, 113, 107)");
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("menuitem", { name: "Edit task" }).click();
    const close = page.getByTestId("edit-task-modal").getByRole("button", { name: "Close" });
    await close.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(close).toHaveCSS("outline-color", "rgb(14, 122, 107)");
  });

  test("a lane can be hidden from the title bar's lane filter", async ({ page }) => {
    await open(page);
    const viewFilters = page.getByRole("button", { name: "View and filters" });
    await viewFilters.click();
    await page.getByTestId("filter-sheet-hide-pipelines").check();
    await page.getByTestId("filter-sheet-done").click();
    await page.reload();
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible();
    await expect(page.getByTestId("task-board-pipelines-lane")).toHaveCount(0);
    const strip = page.getByTestId("campaign-strip-board-demo-toggle");
    const [count, marks] = [
      (await strip.locator(".lane-strip-progress").boundingBox())!,
      (await strip.locator(".lane-strip-seg").boundingBox())!,
    ];
    expect(marks.width).toBe(40);
    expect(marks.x).toBeGreaterThan(count.x + count.width);
    // the lanes are independent choices
    await viewFilters.click();
    await page.getByTestId("filter-sheet-hide-campaigns").check();
    await page.getByTestId("filter-sheet-done").click();
    await expect(page.getByTestId("task-board-campaigns-lane")).toHaveCount(0);
    await expect(page.getByTestId("task-board-pipelines-lane")).toHaveCount(0);
  });
});

test.describe("board in a narrow mouse window", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("gets the tablet board below 1200px, as the shell does", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("campaign-strip-board-demo")).toBeVisible();
    await expect(page.getByTestId("board-lane-filter-trigger")).toBeVisible();
    await expect(page.getByTestId("column-draft")).toBeVisible();
  });
});

test.describe("board on the desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("keeps the title-bar controls and offers no Undo", async ({ page, board }) => {
    const { taskId } = board.task;
    await open(page);
    await expect(page.getByTestId("view-toggle-board")).toBeVisible();
    // the title bar still shows everything with labels, here and on another page
    await expect(page.locator(".page-head")).toHaveAttribute("data-fit", "0");
    await page.goto("/triage");
    await expect(page.locator(".page-head")).toHaveAttribute("data-fit", "0");
    await open(page);
    await expect(page.getByTestId("phone-board-filter")).toHaveCount(0);
    const padding = await page
      .getByTestId("column-draft")
      .evaluate((el) => getComputedStyle(el.closest(".board-end-gap")!).paddingBottom);
    expect(padding).toBe("24px");
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-trigger-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).press("Enter");
    await expect(page.getByTestId("column-in-progress").getByText("116-board task")).toBeVisible();
    await expect(page.getByTestId("undo-toast")).toHaveCount(0);
  });
});
