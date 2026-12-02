import { test, expect } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { assertTempPath } from "../helpers/temp-dir";
import { cleanupProject, cleanupTask, seedProject, seedTask, type SeededProject } from "../helpers/fixtures";
import { seedClaudeJsonlEvents } from "../helpers/claude-jsonl";
import { isolatedRegistryDir } from "../helpers/isolated-store";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

/*
 * Watcher answer line in Mission activity — real browser (assistant-sessions
 * WU 11, FR-01.10). Every answer a Leadwright watcher wrote into a task's
 * session shows as one line in that task's Mission activity, with the purple
 * assistant pill; without leadwright.json nothing new shows.
 *
 * No Claude Code and no daemon run here: the answer route's audit file
 * (`<registry>/assistant-answer-audit.jsonl`) is written the way the route
 * writes it, under the isolated stack's temp registry, and removed after
 * each test. leadwright.json lives under the stack's temp HOME.
 */
const LEADS_ROOT = guardedLeadsRoot();
const STATE_PATH = assertTempPath(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE));
const AUDIT_PATH = assertTempPath(path.join(isolatedRegistryDir(), "assistant-answer-audit.jsonl"));

function writeAudit(taskId: string, sessionUuid: string): void {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  const base = { v: 1, event: "sent", taskId, sessionUuid, assistant: "watcher" };
  const lines = [
    { ...base, at, turnRef: "a-1", turnKeys: ["a-1", "toolu_1"], kind: "menu", option: 2, label: "Green", writtenHash: "h1" },
    { v: 1, event: "landed", at, taskId, turnRef: "a-1", landed: true },
    { ...base, at: new Date().toISOString(), turnRef: "a-2", turnKeys: ["a-2"], kind: "text", preview: "Yes, publish it on Friday.", writtenHash: "h2" },
  ];
  writeFileSync(AUDIT_PATH, lines.map((l) => `${JSON.stringify(l)}\n`).join(""), "utf8");
}

test.describe("Watcher answer lines in Mission activity (WU 11)", () => {
  let project: SeededProject;
  const taskIds: string[] = [];

  test.beforeEach(async ({ request }) => {
    project = await seedProject(request, { name: "assistant-answer-mission-line" });
  });

  test.afterEach(async ({ request }) => {
    removeLeadsPath(STATE_PATH);
    rmSync(AUDIT_PATH, { force: true });
    for (const id of taskIds) await cleanupTask(request, id);
    taskIds.length = 0;
    await cleanupProject(request, project);
  });

  // @covers FR-01.10
  test("each sent answer is one line with the assistant pill; without Leadwright none shows", async ({ page, request }) => {
    const task = await seedTask(request, { title: "Weekly plan", projectId: project.projectId, cwd: project.path });
    taskIds.push(task.taskId);
    seedClaudeJsonlEvents({
      sessionUuid: task.sessionUuid,
      cwd: task.cwd,
      events: [
        { type: "user", message: { role: "user", content: [{ type: "text", text: "plan the week" }] } },
        { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Shall I publish it on Friday?" }] } },
      ],
    });
    writeAudit(task.taskId, task.sessionUuid);

    // Without leadwright.json the WebUI shows nothing new, even with an audit on disk.
    await page.goto(`/tasks/${task.taskId}`);
    await page.getByTestId("mission-tab-mission").click();
    await expect(page.getByTestId("mission-activity-feed")).toBeVisible();
    await expect(page.getByTestId("mission-feed-answer")).toHaveCount(0);

    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(STATE_PATH, leadwrightStateJson({ watcher: { name: "Weekly watcher", stage: "acts" } }), "utf8");
    await page.reload();
    await page.getByTestId("mission-tab-mission").click();
    const lines = page.getByTestId("mission-activity-feed").getByTestId("mission-feed-answer");
    await expect(lines).toHaveCount(2, { timeout: 20_000 });
    await expect(lines.nth(0)).toContainText("chose 2. Green");
    await expect(lines.nth(1)).toContainText("Yes, publish it on Friday.");
    await expect(page.getByRole("img", { name: "Answered by assistant watcher" })).toHaveCount(2);
  });
});
