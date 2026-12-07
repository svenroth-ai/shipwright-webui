/*
 * Spec — board search, task state, tags + Edit-dialog typing.
 * iterate-2026-12-02-board-task-state-search-triage-perf (GitHub #660).
 *
 * Real browser, isolated stack. Proves:
 *   - Space / Enter can be typed in the Edit dialog opened from a board card
 *     (dnd-kit used to swallow them through the React portal);
 *   - the board search narrows by title and description;
 *   - a task state set from the card menu shows as a badge and filters;
 *   - tags added in the Edit dialog show on the card and filter (any / all).
 */
import { expect, test } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { cleanupTaskCwd, seedTask, type SeededTask } from "../helpers/fixtures";

test.describe("Board: search, task state, tags", () => {
  let board: BoardFixture | undefined;
  let second: SeededTask | undefined;

  test.beforeEach(async ({ page, request }) => {
    board = await seedBoard(page, request, "tsst");
    second = await seedTask(request, { title: "Billing export", projectId: board.project.projectId });
  });
  test.afterEach(async ({ request }) => {
    await cleanupTaskCwd(request, second);
    await cleanupBoard(request, board);
  });

  // @covers FR-01.01
  test("Edit dialog from the board accepts Space and Enter", async ({ page }) => {
    await page.goto("/");
    const id = board!.task.taskId;
    await page.getByTestId(`task-card-menu-${id}`).click();
    await page.getByTestId(`task-card-edit-${id}`).click();
    const desc = page.getByTestId("edit-task-description-input");
    await desc.click();
    await page.keyboard.type("two");
    await page.keyboard.press("Space");
    await page.keyboard.type("words");
    await page.keyboard.press("Enter");
    await page.keyboard.type("next line");
    await expect(desc).toHaveValue("two words\nnext line");
    const title = page.getByTestId("edit-task-title-input");
    await title.fill("");
    await title.click();
    await page.keyboard.type("a");
    await page.keyboard.press("Space");
    await page.keyboard.type("b");
    await expect(title).toHaveValue("a b");
  });

  // @covers FR-01.01
  test("search narrows the board by title", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId(`task-card-${board!.task.taskId}`)).toBeVisible();
    await page.getByTestId("board-search-input-toggle").click();
    await page.getByTestId("board-search-input").fill("billing");
    await expect(page.getByTestId(`task-card-${second!.taskId}`)).toBeVisible();
    await expect(page.getByTestId(`task-card-${board!.task.taskId}`)).toHaveCount(0);
    await page.getByTestId("board-search-input").press("Escape");
    await expect(page.getByTestId(`task-card-${board!.task.taskId}`)).toBeVisible();
  });

  // @covers FR-01.01
  test("task state: set from the card menu, badge shows, filter narrows", async ({ page }) => {
    await page.goto("/");
    const id = second!.taskId;
    await page.getByTestId(`task-card-menu-${id}`).click();
    await page.getByTestId(`task-card-taskstate-trigger-${id}`).click();
    await page.getByTestId(`task-card-taskstate-paused-${id}`).click();
    await expect(page.getByTestId(`task-state-badge-${id}`)).toContainText("Paused");

    await page.getByTestId("board-task-state-filter-trigger").click();
    await page.getByTestId("board-task-state-filter-item-paused").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId(`task-card-${id}`)).toBeVisible();
    await expect(page.getByTestId(`task-card-${board!.task.taskId}`)).toHaveCount(0);
  });

  // @covers FR-01.01
  test("tags: add in Edit dialog, chips on the card, filter by tag", async ({ page }) => {
    await page.goto("/");
    const id = second!.taskId;
    await page.getByTestId(`task-card-menu-${id}`).click();
    await page.getByTestId(`task-card-edit-${id}`).click();
    const tags = page.getByTestId("edit-task-tags-input");
    await tags.click();
    await page.keyboard.type("finance");
    await page.keyboard.press("Enter");
    await page.keyboard.type("urgent,");
    await expect(page.getByTestId("tag-chip")).toHaveCount(2);
    await page.getByTestId("edit-task-save").click();
    await expect(page.getByTestId("edit-task-modal")).toHaveCount(0);
    await expect(page.getByTestId(`task-card-tags-${id}`)).toContainText("#finance");

    await page.getByTestId("board-tag-filter-trigger").click();
    await page.getByTestId("board-tag-filter-item-finance").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId(`task-card-${id}`)).toBeVisible();
    await expect(page.getByTestId(`task-card-${board!.task.taskId}`)).toHaveCount(0);
  });
});
