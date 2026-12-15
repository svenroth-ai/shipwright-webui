import { expect } from "@playwright/test";

import { open, PHONE, settled, test } from "../helpers/board-device-fixture";
import { measure } from "../helpers/touch-measure";

test.describe("board on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("New task and Edit task are full-height sheets with their buttons in reach", async ({ page, board }) => {
    const { taskId } = board.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("button", { name: /Edit/ }).click();
    const edit = page.getByTestId("edit-task-modal");
    await expect(edit).toHaveClass(/sw-sheet--bottom/);
    await expect(edit).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("edit-task-save")).toBeInViewport();
    await expect(page.getByTestId("edit-task-modal-body")).toBeVisible();
    await edit.getByRole("button", { name: "Close" }).click();

    await page.goto("/");
    await page.locator('[data-testid^="create-menu"]').first().click();
    await page.getByTestId("create-menu-item-new-task").press("Enter");
    const created = page.locator('[data-testid^="new-issue-modal-new-"].sw-sheet--bottom');
    await expect(created).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("new-issue-launch-btn")).toBeInViewport();
    await expect(page.getByTestId("new-issue-save-btn")).toBeInViewport();
    await settled(created);
    expect(await measure(page, "smallFields(16)")).toEqual([]);
  });

  test("turning the phone keeps the Edit sheet and what was typed", async ({ page, board }) => {
    const { taskId } = board.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("button", { name: /Edit/ }).click();
    const edit = page.getByTestId("edit-task-modal");
    const title = edit.getByRole("textbox").first();
    await title.fill("half typed before turning");
    for (const size of [{ width: 844, height: 390 }, PHONE]) {
      await page.setViewportSize(size);
      await expect(page.locator("html")).toHaveAttribute("data-width", size.width < 600 ? "compact" : "medium");
      await expect(edit).toHaveClass(/sw-sheet--bottom/);
      await expect(title).toHaveValue("half typed before turning");
      await expect(page.getByTestId("edit-task-save")).toBeInViewport();
    }
    // a drag down on the head leaves the form alone
    const head = (await edit.getByTestId("sheet-drag-handle").boundingBox())!;
    await page.mouse.move(head.x + 60, head.y + 10);
    await page.mouse.down();
    await page.mouse.move(head.x + 60, head.y + 500, { steps: 8 });
    await page.mouse.up();
    await expect(title).toHaveValue("half typed before turning");
  });

  test("Continue pipeline is a full-height sheet", async ({ page }) => {
    await open(page);
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("create-menu-item-continue-pipeline").press("Enter");
    const sheet = page.getByTestId("continue-pipeline-modal");
    await expect(sheet).toHaveClass(/sw-sheet--bottom/);
    await expect(sheet).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("continue-pipeline-single-ptk-bbbb")).toBeVisible();
    await expect(page.getByTestId("continue-pipeline-launch-btn")).toBeInViewport();
  });
});
