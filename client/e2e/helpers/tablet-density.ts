/*
 * Shared setup of the tablet density specs (FR-01.38): a registered project with files and two output rows.
 */
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { serverBase, setView, trustFolder } from "./chat-task";
import { cleanupProject, seedProject, seedTask, setActiveProject } from "./fixtures";
import { cleanupTask } from "./task-fixture";
import { expectReach, touchOf } from "./touch-area";

export const TABLET = { width: 820, height: 1180 };
export const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

export const visible = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`).first();

/** Drawn height (and font), and a touch area of 44px in height that no neighbour takes away. */
export async function drawn(locator: Locator, where: string, height: number, font?: string): Promise<void> {
  await expect(locator, where).toBeVisible();
  const t = await touchOf(locator);
  expect(Math.abs(t.h - height), `${where}: drawn ${t.h}px, expected ${height}`).toBeLessThanOrEqual(1);
  if (font) expect(t.font, `${where}: font`).toBe(font);
  expect(t.areaH, `${where}: touch area`).toBeGreaterThanOrEqual(43.5);
  await expectReach(locator, where);
}

/**
 * A chat task in a registered project, with files in its folder: the project filter, the file tree rows and
 * the info panel's output rows (their files must exist) all render.
 */
export async function withTaskFiles(page: Page, request: APIRequestContext, title: string, body: (taskId: string, projectId: string) => Promise<void>, extra: string[] = []) {
  const project = await seedProject(request, { name: title, color: "#0f766e" });
  const files = Object.fromEntries([["README.md", "# readme\n"], ["notes.md", "notes\n"], ...extra.map((name) => [name, "more\n"])]);
  const task = await seedTask(request, { title, projectId: project.projectId, cwd: project.path, files });
  try {
    await trustFolder(project.path);
    await setView(request, "chat");
    await setActiveProject(page, project.projectId);
    await page.route("**/api/external/tasks/*/session-info", (route) => route.fulfill({
      json: {
        status: "ok",
        info: {
          sessionUuid: "00000000-0000-4000-8000-000000000000",
          context: { tokens: 1200, model: "claude-opus-4-7", at: null, compactedSince: false, tokensAfterCompaction: null },
          compaction: { count: 0, last: null },
          outputs: Object.keys(files).map((name, i) => ({ path: `${project.path}/${name}`, tool: "Write", firstAt: null, lastAt: `2026-01-0${i + 1}T00:00:00Z`, agentId: null })),
          remoteControl: { active: false, onceEnabled: false, pid: null },
          subagents: [],
          scan: { truncated: false, scannedBytes: 1, sizeBytes: 1, outputsTruncated: 0, subagentsTruncated: 0 },
        },
      },
    }));
    await body(task.taskId, project.projectId);
  } finally {
    await setView(request, "terminal").catch(() => undefined);
    await cleanupTask(request, task.taskId);
    await cleanupProject(request, project);
  }
}

/** A registered project with one task, so the Board has its header tools. */
export async function withBoard(page: Page, request: APIRequestContext, body: (projectId: string) => Promise<void>) {
  await withTaskFiles(page, request, "Density board", (_taskId, projectId) => body(projectId));
}

export async function openChat(page: Page, taskId: string) {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
}
