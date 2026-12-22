/*
 * chat-field-after-send.spec.ts - the message field is empty after a send, on the desktop and on the phone project
 * (FR-01.86, unit 3a leftover E-9). The CLI is the scripted stand-in fake-claude.mjs.
 */
import { test, expect } from "@playwright/test";

import { idle, serverBase, withChatTask } from "../helpers/chat-task";

test.describe("chat message field", () => {
  // @covers FR-01.86
  test("the field is empty after a send and the conversation goes on", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Field after send", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      const field = page.getByTestId("chat-input");
      await expect(field).toBeEnabled({ timeout: 15_000 });
      await field.fill("hello");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-user").first()).toBeVisible({ timeout: 20_000 });
      await expect(field).toHaveValue("");
      await idle(page);
      await expect(field).toHaveValue("");
      await expect(page.getByTestId("chat-send")).toBeDisabled();
    });
  });
});
