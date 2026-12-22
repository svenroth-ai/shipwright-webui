/*
 * chat-remote-start.spec.ts - Remote Control reaches a RESTING chat without a message, on an explicit act only (FR-01.86 unit 3a,
 * R-1..R-6) in a real browser on the isolated stack. The CLI is the stand-in fake-claude.mjs, which answers `initialize` and
 * `remote_control` without a user message.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";
const vis = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();
const showInfo = async (page: Page) => { if (phone()) await page.getByTestId("pane-tab-info").click(); };
const rcState = (page: Page, state: string) => expect(vis(page, "env-rc-state")).toHaveAttribute("data-state", state, { timeout: 20_000 });

/** A chat with one finished turn, then its process stopped: a resting chat with an earlier conversation. */
async function rest(page: Page, taskId: string) {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  await say(page, "hello");
  await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
  await idle(page);
  await page.getByTestId("task-detail-menu-trigger").click();
  await page.getByText("Stop chat session").click();
  await expect(page.getByTestId("chat-ended")).toContainText(/stopped/i, { timeout: 20_000 });
  await expect(page.getByTestId("chat-ended")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
}

test.describe("Remote Control for a resting chat", () => {
  // @covers FR-01.86
  test("switching on connects a resting chat without a message", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Rest switch", true, async (taskId) => {
      await rest(page, taskId);
      await showInfo(page);
      await expect(vis(page, "env-rc-switch")).not.toBeChecked();
      await vis(page, "env-rc-switch").click();
      await rcState(page, "connected");
      await expect(vis(page, "env-rc-switch")).toBeChecked();
      await expect(page.getByTestId("chat-user")).toHaveCount(1); // no message was sent
    });
  });

  // @covers FR-01.86
  test("with the setting on, the resting chat is not started by opening it; Connect now starts it", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Rest connect", true, async (taskId) => {
      await rest(page, taskId);
      try {
        expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
        await page.reload();
        await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
        await showInfo(page);
        await rcState(page, "waiting");
        await expect(vis(page, "env-rc-note")).toContainText("Connects with your next message");
        await page.waitForTimeout(3_000);
        await rcState(page, "waiting"); // opening the chat started nothing
        await vis(page, "env-rc-connect").click();
        await rcState(page, "connected");
        await expect(vis(page, "env-rc-connect")).toHaveCount(0);
      } finally {
        await request.put("/api/settings", { data: { chatRemoteControl: false } });
      }
    });
  });

  // @covers FR-01.86
  test("a chat that never had a conversation offers no Connect now and stays at 'Connects with your next message'", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Rest none", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await showInfo(page);
      await vis(page, "env-rc-switch").click();
      await rcState(page, "waiting");
      await expect(vis(page, "env-rc-connect")).toHaveCount(0);
    });
  });
});
