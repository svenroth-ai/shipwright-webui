/*
 * chat-activity.spec.ts — what runs in a chat: an agent, a background shell, the CLI's own working text (FR-01.86; AC 8 to 12).
 * The CLI is the scripted stand-in fake-claude.mjs (prompts `agent`, `shell`, `shellstop`, `garbage`, `interim`); its task lines are
 * constructed from the field lists, the recorded shapes are covered by the server's fixture tests.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = (): boolean => test.info().project.name === "mobile-chromium";
const open = async (page: Page, taskId: string) => {
  await page.setViewportSize(phone() ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("chat activity", () => {
  // @covers FR-01.86
  test("an agent runs: a strip names it, then its step shows what it returned as formatted text", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat activity agent", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "agent");
      await expect(page.getByTestId("chat-running-agent")).toContainText("Check the readme", { timeout: 20_000 });
      await expect(page.getByTestId("chat-working")).toContainText("Reading README.md"); // the CLI's own words (AC 11)
      await noOverflow(page);
      await idle(page);
      await expect(page.getByTestId("chat-running")).toHaveCount(0); // finished: the strip leaves the DOM
      await page.getByTestId("chat-activity").first().getByRole("button").first().click();
      const step = page.getByTestId("chat-step").first();
      await step.getByRole("button").click();
      const result = page.getByTestId("chat-task-result");
      await expect(result.locator("h2")).toHaveText("Findings"); // formatted, not raw markdown
      await expect(result.locator("strong")).toHaveText("Setup");
      await expect(result).toContainText("The readme explains the setup"); // the agent's summary
      await noOverflow(page);
    });
  });

  // @covers FR-01.86
  test("text Claude writes between two tool calls stands in the conversation as a normal answer", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat interim text", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "interim");
      await idle(page);
      const answers = page.locator(".chat-row-text");
      await expect(answers).toHaveText(["Noted, I look at the readme first.", "The readme is fine."]); // visible without opening anything, in the order it was written
      await expect(page.getByTestId("chat-activity").last()).toBeVisible(); // the step after it keeps its own muted line
      await noOverflow(page);
    });
  });

  // @covers FR-01.86
  test("a shell keeps running after the turn and leaves the strip when the CLI's list empties", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat activity shell", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "shell");
      await idle(page);
      await expect(page.getByTestId("chat-running-shell")).toContainText("Dev server");
      await noOverflow(page);
      await say(page, "shellstop");
      await idle(page);
      await expect(page.getByTestId("chat-running")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("unknown status lines raise no warning, only one quiet line per kind", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat activity quiet", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "garbage");
      await idle(page);
      const lines = page.getByTestId("chat-feed-notice");
      await expect(lines.filter({ hasText: "status line this version does not know" })).toHaveCount(2); // from_the_future and brand_new_thing
      await expect(lines.filter({ hasText: "does not understand" })).toHaveCount(1); // the line that is not JSON stays a warning
    });
  });
});
