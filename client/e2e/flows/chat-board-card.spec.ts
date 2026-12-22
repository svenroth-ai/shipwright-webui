/*
 * chat-board-card.spec.ts - the board card in chat view (FR-01.86, O-1) in a real browser on the isolated stack: a never-started
 * task offers Start (no Launch), no card offers Resume, and Start opens the task with the start text as the first message.
 */
import { test, expect } from "@playwright/test";

import { cleanupProject, seedProject, setActiveProject } from "../helpers/fixtures";
import { cleanupTask } from "../helpers/fixtures";
import { serverBase, setView, trustFolder } from "../helpers/chat-task";

test.describe("board card in chat view", () => {
  // @covers FR-01.86
  test("Start is offered for a never-started task, Resume for none, and Start opens the chat with the start text", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    const project = await seedProject(request, { name: "chat-board-card", adopted: true });
    let fresh = "";
    let started = "";
    try {
      await trustFolder(project.path);
      await setView(request, "chat");
      await setActiveProject(page, project.projectId);
      const make = async (title: string, description?: string) => {
        const res = await request.post("/api/external/tasks", { data: { title, cwd: project.path, projectId: project.projectId, actionId: "new-task", ...(description ? { description } : {}) } });
        expect(res.ok(), await res.text()).toBe(true);
        return ((await res.json()) as { task: { taskId: string } }).task.taskId;
      };
      fresh = await make("Board card start", "alpha beta gamma");
      await page.goto(`${serverBase()}/`);
      await expect(page.getByTestId(`task-card-${fresh}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`task-card-start-${fresh}`)).toBeVisible();
      await expect(page.getByTestId(`task-card-launch-${fresh}`)).toHaveCount(0);
      await expect(page.getByTestId(`task-card-resume-${fresh}`)).toHaveCount(0);
      await expect(page.locator('[data-testid^="task-card-resume-"]')).toHaveCount(0);
      await page.getByTestId(`task-card-start-${fresh}`).getByTestId("terminal-launch-solid-start").click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${fresh}$`), { timeout: 20_000 });
      await expect(page.getByTestId("chat-user").first()).toContainText("alpha beta gamma", { timeout: 20_000 });
      await expect(page.getByTestId("embedded-terminal")).toHaveCount(0);
      started = fresh;
      // The started task is idle later and still offers no Resume on the board.
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "idle", { timeout: 30_000 });
      await page.goto(`${serverBase()}/`);
      await expect(page.getByTestId(`task-card-${started}`)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`task-card-resume-${started}`)).toHaveCount(0);
      await expect(page.getByTestId(`task-card-start-${started}`)).toHaveCount(0);
    } finally {
      await setView(request, "terminal").catch(() => undefined);
      await cleanupTask(request, fresh);
      await cleanupProject(request, project);
    }
  });
});
