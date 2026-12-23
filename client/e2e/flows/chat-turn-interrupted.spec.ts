/*
 * chat-turn-interrupted.spec.ts - a chat whose last turn was cut off says so when it is shown again (FR-01.86), in a
 * real browser on the isolated stack. The stand-in CLI writes its session file like the real one: `hold` leaves a
 * message there that nothing answered, and stopping the chat session ends the process. A second test seeds a file
 * that was written a moment ago with no process of this server behind it, as after a server restart.
 */
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";

const phone = () => test.info().project.name === "mobile-chromium";

const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  if (phone()) await page.getByTestId("pane-tab-terminal").click(); // on a phone the chat is one of the page's tabs
  await expect(page.getByTestId("chat-input")).toBeVisible();
};

/** The task's session file as a killed process leaves it: one message, written now. Only in the harness's temp home. */
async function seedUnanswered(request: APIRequestContext, taskId: string) {
  assertHomeIsUnderTemp(undefined, undefined, "a seeded session file");
  const body = (await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task?: { cwd?: string; sessionUuid?: string }; cwd?: string; sessionUuid?: string };
  const task = body.task ?? body;
  expect(task.cwd, "the task's folder").toBeTruthy();
  expect(task.sessionUuid, "the task's session id").toBeTruthy();
  const dir = path.join(os.homedir(), ".claude", "projects", (await fs.realpath(task.cwd!)).replace(/[^A-Za-z0-9]/g, "-"));
  await fs.mkdir(dir, { recursive: true });
  const line = { type: "user", sessionId: task.sessionUuid, timestamp: new Date().toISOString(), message: { role: "user", content: "cut off by a restart" } };
  await fs.writeFile(path.join(dir, `${task.sessionUuid}.jsonl`), `${JSON.stringify(line)}\n`, "utf8");
}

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
      // Well inside the busy window: the server knows its own child's exit, no second look is needed.
      await expect(line).toHaveText("This turn was interrupted", { timeout: 10_000 });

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

  // @covers FR-01.86
  test("a file written a moment ago reads as interrupted once it has stayed unchanged", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Cut off by a restart", true, async (taskId) => {
      await seedUnanswered(request, taskId);
      const line = page.getByTestId("chat-turn-interrupted");
      await open(page, taskId);
      await expect(page.getByTestId("chat-user")).toContainText("cut off by a restart", { timeout: 20_000 });
      await expect(line).toHaveCount(0); // another Claude may still be writing it
      await expect(line).toHaveText("This turn was interrupted", { timeout: 45_000 }); // no reload: the page is told
    });
  });
});
