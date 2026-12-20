/*
 * chat-process-limit.spec.ts - a limit on chats running at once (FR-01.86, unit 4c; AC-1, AC-2).
 * The server of the isolated stack reads SHIPWRIGHT_CHAT_MAX_PROCESSES from its environment, which the
 * stack inherits from the command that starts it. Run with the limit at 1:
 *   SHIPWRIGHT_CHAT_MAX_PROCESSES=1 node e2e/isolated-stack.mjs --project=chromium e2e/flows/chat-process-limit.spec.ts
 * Without that value the flow is skipped (the stack cannot take a per-spec environment variable).
 * The pages open on the server's own origin (see chat-pane.spec.ts, E-23).
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "../helpers/task-fixture";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;

const setView = async (request: APIRequestContext, value: string) => {
  expect((await request.put("/api/settings", { data: { taskView: value } })).ok()).toBe(true);
};
async function trustFolder(cwd: string): Promise<void> {
  assertHomeIsUnderTemp(undefined, undefined, "the Claude trust file");
  const real = await fs.realpath(cwd);
  const file = path.join(os.homedir(), ".claude.json");
  let existing: { projects?: Record<string, unknown> } = {};
  try {
    existing = JSON.parse(await fs.readFile(file, "utf8")) as typeof existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`refusing to overwrite ${file}`);
  }
  existing.projects = { ...existing.projects, [real]: { hasTrustDialogAccepted: true } };
  await fs.writeFile(file, JSON.stringify(existing), "utf8");
}
const say = async (page: Page, text: string) => {
  await page.getByTestId("chat-input").fill(text);
  await page.getByTestId("chat-send").click();
};
const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-pane")).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};

test.describe("a limit on chats running at once", () => {
  test.skip(process.env.SHIPWRIGHT_CHAT_MAX_PROCESSES !== "1", "skipped: run with SHIPWRIGHT_CHAT_MAX_PROCESSES=1 in the environment of the command that starts the isolated stack");

  // @covers FR-01.86
  test("with the limit at 1, the second task's chat makes room: the first page keeps saying so, also after a reload, and a message there continues it", async ({ browser, request }) => {
    test.setTimeout(150_000);
    const cwdA = await makeTaskCwd("chat-limit-a-");
    const cwdB = await makeTaskCwd("chat-limit-b-");
    const taskA = await createTask(request, cwdA, "Chat limit A");
    const taskB = await createTask(request, cwdB, "Chat limit B");
    const ctx = await browser.newContext();
    const pageA = await ctx.newPage();
    const pageB = await ctx.newPage();
    try {
      await trustFolder(cwdA);
      await trustFolder(cwdB);
      await setView(request, "chat");

      await open(pageA, taskA);
      await say(pageA, "hello");
      await expect(pageA.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await expect(pageA.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 });

      // The second chat starts at the limit: the resting chat of A ends to make room.
      await open(pageB, taskB);
      await say(pageB, "hello");
      await expect(pageB.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      const madeRoom = /stopped to make room for another one/i;
      // The hint stays: on the open page of A after B has answered, and after a reload of A's page, below the earlier conversation.
      await expect(pageA.getByText(madeRoom)).toHaveCount(1, { timeout: 20_000 });
      await expect(pageA.getByTestId("chat-user")).toHaveCount(1);
      await pageA.reload();
      await expect(pageA.getByTestId("chat-pane")).toBeVisible();
      await expect(pageA.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      await expect(pageA.getByText(madeRoom)).toHaveCount(1, { timeout: 20_000 });
      await expect(pageB.getByText(madeRoom)).toHaveCount(0);

      // A message in A continues A, and now B is the one that makes room.
      await expect(pageA.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(pageA, "second question");
      await expect(pageA.getByTestId("chat-text").last()).toContainText("echo: second question", { timeout: 20_000 });
      await expect(pageA.getByTestId("chat-user")).toHaveCount(2);
      await expect(pageB.getByText(madeRoom)).toHaveCount(1, { timeout: 20_000 });
      await expect(pageB.getByTestId("chat-user")).toHaveCount(1);
      await expect(pageB.getByTestId("chat-text")).toHaveCount(1);
    } finally {
      await ctx.close().catch(() => undefined);
      await setView(request, "terminal").catch(() => undefined);
      await cleanupTask(request, taskA);
      await cleanupTask(request, taskB);
      await cleanupCwd(cwdA);
      await cleanupCwd(cwdB);
    }
  });
});
