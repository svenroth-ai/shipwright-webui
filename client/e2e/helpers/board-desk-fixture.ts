import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { cleanupBoard, seedBoard, type BoardFixture } from "./board-fixture";
import { seedCampaigns } from "./campaign-fixture";
import { seedPipeline } from "./pipeline-fixture";

/** The populated Board shared by the layout and campaign-lane checks. */
export async function seedBoardDesk(page: Page, request: APIRequestContext): Promise<BoardFixture> {
  const board = await seedBoard(page, request, "117-board");
  try {
    seedCampaigns(board.project.path, [{ slug: "desk-demo", status: "active", total: 3, done: 1 }]);
    seedPipeline(board.project.path);
    return board;
  } catch (error) {
    await cleanupBoard(request, board);
    throw error;
  }
}

export async function openBoardDesk(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId("task-board-page")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}
