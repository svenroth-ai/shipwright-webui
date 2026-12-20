/*
 * Shared helpers of the chat browser flows that need a trusted task folder and the scripted stand-in CLI
 * (FR-01.86; see chat-pane.spec.ts for why the pages open on the server's own origin).
 */
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assertHomeIsUnderTemp } from "./leads-home-guard";
import { cleanupCwd, cleanupTask, createTask, makeTaskCwd } from "./task-fixture";

export const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==", "base64");

export const setView = async (request: APIRequestContext, value: string) => {
  expect((await request.put("/api/settings", { data: { taskView: value } })).ok()).toBe(true);
};

export async function trustFolder(cwd: string): Promise<void> {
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

/** A task with a temp folder; the view is set to chat for the body and ALWAYS reset to terminal afterwards. */
export async function withChatTask(request: APIRequestContext, title: string, trusted: boolean, body: (taskId: string) => Promise<void>) {
  const cwd = await makeTaskCwd("chat-mission-");
  const taskId = await createTask(request, cwd, title);
  try {
    if (trusted) await trustFolder(cwd);
    await setView(request, "chat");
    await body(taskId);
  } finally {
    await setView(request, "terminal").catch(() => undefined);
    await cleanupTask(request, taskId);
    await cleanupCwd(cwd);
  }
}

export const say = async (page: Page, text: string) => {
  await page.getByTestId("chat-input").fill(text);
  await page.getByTestId("chat-send").click();
};

export const idle = (page: Page) => expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 30_000 });

/** Opens a task page and counts the chat sockets from the very first request. */
export async function openTracked(page: Page, url: string): Promise<{ open: () => number; opened: () => number }> {
  let opened = 0;
  const live = new Set<unknown>();
  page.on("websocket", (ws) => {
    if (!/\/api\/chat\/[^/]+\/ws/.test(ws.url())) return;
    opened += 1;
    live.add(ws);
    ws.on("close", () => live.delete(ws));
  });
  await page.goto(url);
  return { open: () => live.size, opened: () => opened };
}

export const atEnd = (page: Page) => page.getByTestId("chat-feed").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 64);

export const showMission = (page: Page) => page.getByTestId("mission-tab-mission").click();
export const showFiles = (page: Page) => page.getByTestId("mission-tab-files").click();
