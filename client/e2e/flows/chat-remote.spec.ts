/*
 * chat-remote.spec.ts - Remote Control for a task shown as a chat (FR-01.86; AC-1..AC-7, AC-13) in a real browser on the
 * isolated production stack. The CLI is the scripted stand-in fake-claude.mjs: it answers `remote_control` with the fixture
 * address https://claude.ai/code/session_FIXTURE; the task titles "[remote-message]" and "[remote-refuse]" steer it.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";
const url = (taskId: string) => `${serverBase()}/tasks/${taskId}`;
const showInfo = async (page: Page) => { if (phone()) await page.getByTestId("pane-tab-info").click(); };
const vis = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();

test.describe("chat Remote Control", () => {
  // @covers FR-01.86
  test("switch on connects and shows the link; a message from the phone is labelled; switch off", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote on [remote-message]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await vis(page, "env-rc-switch").click();
      await expect(vis(page, "env-rc-state")).toHaveText("Connected", { timeout: 20_000 });
      await expect(vis(page, "env-rc-link")).toHaveAttribute("href", "https://claude.ai/code/session_FIXTURE");
      if (phone()) await page.getByTestId("pane-tab-terminal").click();
      await expect(page.getByTestId("chat-text").filter({ hasText: "Reply to the phone" })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("from another device").first()).toBeVisible();
      await showInfo(page);
      await vis(page, "env-rc-switch").click();
      await expect(vis(page, "env-rc-state")).toHaveText("Off", { timeout: 20_000 });
    });
  });

  // @covers FR-01.86
  test("a refusal shows the problem and the chat keeps working", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote refuse [remote-refuse]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await vis(page, "env-rc-switch").click();
      await expect(vis(page, "env-rc-problem")).toBeVisible({ timeout: 20_000 });
      await expect(vis(page, "env-rc-state")).toHaveText("Failed");
    });
  });

  // @covers FR-01.86
  test("the setting connects a new chat without a click", async ({ page, request }) => {
    test.setTimeout(120_000);
    expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
    try {
      await withChatTask(request, "Remote setting", true, async (taskId) => {
        await page.goto(url(taskId));
        await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
        await say(page, "hello");
        await idle(page);
        await showInfo(page);
        await expect(vis(page, "env-rc-state")).toHaveText("Connected", { timeout: 20_000 });
      });
    } finally {
      await request.put("/api/settings", { data: { chatRemoteControl: false } });
    }
  });

  // @covers FR-01.86
  test("a refused switch-off says Remote Control may still be on and offers Switch off again", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Remote off refused [remote-off-refuse]", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await idle(page);
      await showInfo(page);
      await vis(page, "env-rc-switch").click();
      await expect(vis(page, "env-rc-state")).toHaveText("Connected", { timeout: 20_000 });
      await vis(page, "env-rc-switch").click();
      await expect(vis(page, "env-rc-state")).toHaveText("May still be on", { timeout: 20_000 });
      await expect(vis(page, "env-rc-problem")).toContainText("may still be on");
      await expect(vis(page, "env-rc-switch")).toHaveText("Switch off");
    });
  });
});
