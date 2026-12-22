/*
 * chat-start.spec.ts - starting a task in the chat (FR-01.86 unit 3; AC-1..AC-9, E-20, E-21) in a real
 * browser on the isolated production stack. The CLI is the scripted stand-in fake-claude.mjs, which answers
 * "echo: <text>" to a text it does not know, so the first message of a conversation proves the start text
 * end to end. Pages open on the server's own origin (see chat-pane.spec.ts, E-23).
 */
import { assertHomeIsUnderTemp } from "../helpers/leads-home-guard";
import { cleanupCwd, cleanupTask, makeTaskCwd } from "../helpers/task-fixture";
import { cleanupProject, seedProject, setActiveProject } from "../helpers/fixtures";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** A launch from a script has no browser headers; the chat starts only for a request the chat guard passes (review round 3). */
const sameOrigin = (page: { url(): string }): Record<string, string> => ({ origin: new URL(page.url()).origin, "sec-fetch-site": "same-origin" });


const serverBase = () => `http://127.0.0.1:${process.env.PORT ?? "3847"}`;

const putSettings = async (request: APIRequestContext, data: Record<string, unknown>) => {
  expect((await request.put("/api/settings", { data })).ok()).toBe(true);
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
async function newTask(request: APIRequestContext, cwd: string, title: string, description?: string, projectId?: string): Promise<string> {
  // A task of a real project gets the bundled actions; its "new-task" action carries the description as the start command.
  const res = await request.post("/api/external/tasks", { data: { title, cwd, ...(description ? { description } : {}), ...(projectId ? { projectId, actionId: "new-task" } : {}) } });
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { task: { taskId: string } }).task.taskId;
}
async function withTask(request: APIRequestContext, o: { title: string; description?: string; trusted?: boolean; plain?: boolean }, body: (taskId: string) => Promise<void>) {
  // plain: a task of no project has no action, so its launch carries no start command (AC-4).
  const project = o.plain ? undefined : await seedProject(request, { name: `chat-start ${o.title}`, adopted: true });
  const cwd = project ? project.path : await makeTaskCwd("chat-start-");
  const taskId = await newTask(request, cwd, o.title, o.description, project?.projectId);
  try {
    if (o.trusted !== false) await trustFolder(cwd);
    await putSettings(request, { taskView: "chat" });
    await body(taskId);
  } finally {
    await putSettings(request, { taskView: "terminal", chatDefaultMode: "default" }).catch(() => undefined);
    await cleanupTask(request, taskId);
    if (project) await cleanupProject(request, project);
    else await cleanupCwd(cwd);
  }
}
const openTask = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-pane")).toBeVisible();
};
const taskState = async (request: APIRequestContext, taskId: string) =>
  ((await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { state: string } }).task.state;

test.describe("starting a task in the chat", () => {
  // @covers FR-01.86
  test("AC-1: the Settings switch shows Terminal by default, saves Chat, and the task page then shows the chat", async ({ page, request }) => {
    await putSettings(request, { taskView: "terminal" });
    const cwd = await makeTaskCwd("chat-start-");
    const taskId = await newTask(request, cwd, "Switch task");
    try {
      await page.goto(`${serverBase()}/settings/terminal`);
      await expect(page.getByTestId("settings-task-view-terminal")).toHaveAttribute("aria-checked", "true");
      await page.getByTestId("settings-task-view-chat").click();
      await expect.poll(async () => ((await (await request.get("/api/settings")).json()) as { data: { taskView?: string } }).data.taskView).toBe("chat");
      await openTask(page, taskId);
    } finally {
      await putSettings(request, { taskView: "terminal" }).catch(() => undefined);
      await cleanupTask(request, taskId);
      await cleanupCwd(cwd);
    }
  });

  // @covers FR-01.86
  test("AC-2 and AC-9: Start sends the start command as the first message, once, and the button is gone afterwards", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Start task", description: "alpha beta gamma" }, async (taskId) => {
      await openTask(page, taskId);
      await expect(page.getByTestId("chat-empty")).toContainText("Press Start to begin this task");
      const start = page.getByTestId("cta-start-task");
      await expect(start).toBeEnabled();
      await start.dblclick(); // a second press must not send a second start text
      await expect(page.getByTestId("chat-user").first()).toContainText("alpha beta gamma", { timeout: 20_000 });
      await expect(page.getByTestId("chat-text").last()).toContainText("echo:", { timeout: 20_000 });
      await expect(page.getByTestId("cta-start-task")).toHaveCount(0);
      await expect(page.getByTestId("cta-copy-resume-command")).toHaveCount(0);
      await expect(page.getByTestId("chat-user")).toHaveCount(1); // exactly once in the already mounted pane
      await expect(page.getByTestId("embedded-terminal")).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("chat-user")).toHaveCount(1); // and once after a reload
    });
  });

  // @covers FR-01.86
  test("AC-9: a second tab pressing Start for the same task sends nothing more", async ({ page, request, context }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Two tabs", description: "once only" }, async (taskId) => {
      const other = await context.newPage();
      await openTask(page, taskId);
      await openTask(other, taskId);
      await page.getByTestId("cta-start-task").click();
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      const again = await request.post(`/api/external/tasks/${taskId}/launch`, { data: {}, headers: sameOrigin(page) });
      expect(again.status()).toBe(200);
      expect(await again.json()).toMatchObject({ target: "chat", started: false });
      await expect(page.getByTestId("chat-user")).toHaveCount(1);
      await expect(other.getByTestId("chat-user")).toHaveCount(1);
    });
  });

  // @covers FR-01.86
  test("AC-3: Launch on a board card starts the chat with the start command and no terminal appears", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Board card task", description: "from the card" }, async (taskId) => {
      await page.addInitScript(() => localStorage.removeItem("webui.activeProjectId")); // show every project's cards
      await page.goto(`${serverBase()}/`);
      await page.getByTestId(`task-card-start-${taskId}`).click({ timeout: 20_000 }); // chat view: the card offers Start
      await page.waitForURL(new RegExp(`/tasks/${taskId}`));
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("chat-user").first()).toContainText("from the card", { timeout: 20_000 });
      await expect(page.getByTestId("embedded-terminal")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("AC-3: the new-task dialog launches into the chat", async ({ page, request }) => {
    test.setTimeout(120_000);
    const project = await seedProject(request, { name: "chat-start dialog", adopted: true });
    await trustFolder(project.path);
    await putSettings(request, { taskView: "chat" });
    try {
      await setActiveProject(page, project.projectId);
      await page.goto(`${serverBase()}/`);
      await page.getByTestId("create-menu-caret").click();
      await page.getByTestId("create-menu-item-new-task").click();
      await page.getByPlaceholder(/Fix login redirect bug/).fill("dialog described task");
      const sent = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/launch"));
      await page.getByTestId("new-issue-launch-btn").click();
      expect(await (await sent).json()).toMatchObject({ target: "chat" });
      await page.waitForURL(/\/tasks\//);
      await expect(page.getByTestId("chat-user").first()).toContainText("/shipwright-project", { timeout: 20_000 }) // the new-task action starts with its slash command;
      await expect(page.getByTestId("embedded-terminal")).toHaveCount(0);
    } finally {
      await putSettings(request, { taskView: "terminal" }).catch(() => undefined);
      await cleanupProject(request, project);
    }
  });

  // @covers FR-01.86
  test("AC-4: a plain task without a description sends nothing and the chat waits for a typed message", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Plain task", plain: true }, async (taskId) => {
      await openTask(page, taskId);
      await page.getByTestId("cta-start-task").click();
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await expect(page.getByTestId("chat-user")).toHaveCount(0);
      await expect(page.getByTestId("chat-empty")).toContainText("Write a message to begin."); // no more "Press Start" after an empty start
      const again = await request.post(`/api/external/tasks/${taskId}/launch`, { data: {}, headers: sameOrigin(page) });
      expect(await again.json()).toMatchObject({ target: "chat", started: false });
    });
  });

  // @covers FR-01.86
  test("AC-5: a started chat task shows no Resume and its menu has no Copy Resume command", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "No resume", description: "begin" }, async (taskId) => {
      await openTask(page, taskId);
      await page.getByTestId("cta-start-task").click();
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByTestId("cta-copy-resume-command")).toHaveCount(0);
      await page.getByTestId("task-detail-menu-trigger").click();
      await expect(page.getByTestId("task-detail-menu-copy-resume-command")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("AC-6 and E-21: an untrusted folder is refused in words, the task stays unstarted, and Open in terminal shows the terminal", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Untrusted", description: "never sent", trusted: false }, async (taskId) => {
      await openTask(page, taskId);
      const answer = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/launch"));
      await page.getByTestId("cta-start-task").click();
      expect((await answer).status()).toBe(409);
      await expect(page.getByTestId("chat-open-terminal").or(page.getByTestId("chat-open-terminal-problem")).first()).toBeVisible({ timeout: 15_000 });
      expect(await taskState(request, taskId)).toBe("draft");
      await page.getByTestId("chat-open-terminal").or(page.getByTestId("chat-open-terminal-problem")).first().click();
      await expect(page.getByTestId("chat-pane")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("AC-7: the terminal prewarm of a chat task is answered chat_target and creates no terminal", async ({ request }) => {
    await withTask(request, { title: "No prewarm", description: "x" }, async (taskId) => {
      const res = await request.post(`/api/terminal/${taskId}/spawn`);
      expect(res.status()).toBe(409);
      expect((await res.json()).error).toBe("chat_target");
    });
  });

  // @covers FR-01.86
  test("E-20: the mode chosen in Settings is the mode a new chat starts in, and a skip-everything mode is refused", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withTask(request, { title: "Mode task", description: "begin" }, async (taskId) => {
      await page.goto(`${serverBase()}/settings/terminal`);
      await page.getByTestId("settings-chat-mode-plan").click();
      await expect.poll(async () => ((await (await request.get("/api/settings")).json()) as { data: { chatDefaultMode?: string } }).data.chatDefaultMode).toBe("plan");
      const refused = await request.put("/api/settings", { data: { chatDefaultMode: "bypassPermissions" } });
      expect(refused.status()).toBe(400);
      await openTask(page, taskId);
      await page.getByTestId("cta-start-task").click();
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 20_000 });
      await page.getByTestId("chat-input").fill("argv");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-text").last()).toContainText("--permission-mode", { timeout: 20_000 });
      await expect(page.getByTestId("chat-text").last()).toContainText("plan");
    });
  });
});
