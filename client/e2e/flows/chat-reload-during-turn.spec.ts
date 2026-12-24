/*
 * chat-reload-during-turn.spec.ts — reloading the page while a turn runs does not interrupt the turn (FR-01.86).
 * The CLI is the scripted stand-in fake-claude.mjs; `step` runs a tool for ~7 s and then answers.
 */
import { test, expect } from "@playwright/test";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";

test.describe("a reload while a turn runs", () => {
  // @covers FR-01.86
  test("the turn goes on and its answer is shown, with no interrupted line", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat reload mid turn", true, async (taskId) => {
      await openTracked(page, `${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "step");
      await expect(page.getByTestId("chat-stop")).toBeVisible();

      await page.reload();
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("chat-stop")).toBeVisible(); // the reload happened while the turn was still running
      await expect(page.getByText("The tests passed.")).toBeVisible({ timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      await expect(page.getByTestId("chat-turn-interrupted")).toHaveCount(0);
    });
  });
});
