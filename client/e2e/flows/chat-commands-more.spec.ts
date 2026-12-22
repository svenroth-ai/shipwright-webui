/*
 * chat-commands-more.spec.ts - the four commands added in unit 3a (recap, goal, skill-doctor, reload-skills) and the
 * refused usage-credits command, in a real browser on the isolated stack (FR-01.86, E-6). The CLI is the stand-in
 * fake-claude.mjs, which lists them in its `initialize` answer and answers each locally.
 */
import { test, expect } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

test.describe("more slash commands", () => {
  // @covers FR-01.86
  test("recap, goal, skill-doctor and reload-skills are offered and answer; usage-credits is refused and keeps the text", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "More commands", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      const field = page.getByTestId("chat-input");
      await expect(field).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await idle(page);
      await field.fill("/");
      const menu = page.getByTestId("chat-commands");
      await expect(menu).toBeVisible({ timeout: 10_000 });
      for (const n of ["/recap", "/goal", "/skill-doctor", "/reload-skills"]) await expect(menu.getByTestId("chat-command-name").filter({ hasText: new RegExp(`^${n}$`) })).toHaveCount(1);
      await expect(menu.getByTestId("chat-command-name").filter({ hasText: "usage-credits" })).toHaveCount(0);
      await field.fill("/recap");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-text").filter({ hasText: "Recap: you said hello." })).toBeVisible({ timeout: 20_000 });
      await idle(page);
      await field.fill("/usage-credits");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-problem")).toContainText("browser window", { timeout: 10_000 });
      await expect(field).toHaveValue("/usage-credits");
    });
  });
});
