/*
 * chat-history-after-restart.spec.ts — the earlier conversation is in the chat after the chat session was stopped
 * (FR-01.86, "the earlier conversation"; AC-1, AC-4). The CLI is the scripted stand-in fake-claude.mjs, which
 * writes its session JSONL like the real one; the server reads it back when the chat opens again.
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

test.describe("chat history after a restart", () => {
  // @covers FR-01.86
  test("stop the chat session, open it again: the earlier message and reply are shown once, and a new message continues below them", async ({ page, request }) => {
    test.setTimeout(120_000);
    const cwd = await makeTaskCwd("chat-history-");
    const taskId = await createTask(request, cwd, "Chat history e2e");
    try {
      await trustFolder(cwd);
      await setView(request, "chat");
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").last()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 });

      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByText("Stop chat session").click();
      await expect(page.getByTestId("chat-ended")).toContainText(/stopped/i, { timeout: 20_000 });
      // The page reconnects to a new chat session: its first snapshot already holds the earlier conversation.
      await expect(page.getByTestId("chat-disconnected")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByTestId("chat-ended")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByText("The earlier conversation could not be loaded.")).toHaveCount(0); // a timeout of the read must fail here as a timeout
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByTestId("chat-user").first()).toContainText("hello");
      await expect(page.getByTestId("chat-text")).toHaveCount(1);
      await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in");
      await expect(page.getByTestId("chat-empty")).toHaveCount(0);

      await say(page, "second question");
      await expect(page.getByTestId("chat-text").last()).toContainText("echo: second question", { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 });
      await expect(page.getByTestId("chat-user")).toHaveCount(2);
      await expect(page.getByTestId("chat-text")).toHaveCount(2);

      // A fresh page on the live session shows the same conversation, nothing twice.
      await page.reload();
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("chat-user")).toHaveCount(2, { timeout: 20_000 });
      await expect(page.getByText("The earlier conversation could not be loaded.")).toHaveCount(0);
      await expect(page.getByTestId("chat-text")).toHaveCount(2);
      await expect(page.getByTestId("chat-user").nth(0)).toContainText("hello");
      await expect(page.getByTestId("chat-user").nth(1)).toContainText("second question");
    } finally {
      await setView(request, "terminal").catch(() => undefined);
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });
});
