/*
 * chat-turn-interrupted.spec.ts - a chat whose last turn was cut off says so when it is shown again (FR-01.86), in a
 * real browser on the isolated stack. The stand-in CLI writes its session file like the real one: `hold` leaves a
 * message there that nothing answered, and stopping the chat session ends the process.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";

const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  if (phone()) await page.getByTestId("pane-tab-terminal").click(); // on a phone the chat is one of the page's tabs
  await expect(page.getByTestId("chat-input")).toBeVisible();
};

test.describe("an interrupted turn", () => {
  // @covers FR-01.86
  test("a cut off turn reads as interrupted when the chat is shown again, until a new turn starts", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Cut off turn", true, async (taskId) => {
      const line = page.getByTestId("chat-turn-interrupted");
      await open(page, taskId);
      await say(page, "hold");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await expect(line).toHaveCount(0);
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByText("Stop chat session").click();
      await expect(line).toHaveText("This turn was interrupted", { timeout: 30_000 });

      await page.reload();
      await open(page, taskId);
      await expect(line).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("chat-column").locator("> :last-child")).toHaveAttribute("data-testid", "chat-turn-interrupted");

      await say(page, "carry on");
      await expect(page.getByTestId("chat-text").last()).toContainText("echo: carry on", { timeout: 20_000 });
      await idle(page);
      await expect(line).toHaveCount(0);
      await page.reload();
      await open(page, taskId);
      await expect(page.getByTestId("chat-user")).toHaveCount(2, { timeout: 20_000 });
      await expect(line).toHaveCount(0);
    });
  });
});
