import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { assertTempPath } from "../helpers/temp-dir";
import { cleanupProject, cleanupTask, seedProject, seedTask, setActiveProject, type SeededProject } from "../helpers/fixtures";
import { apiUrl } from "../helpers/env";
import { patchStoreRow } from "../helpers/isolated-store";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

/*
 * Interrupted assistant session — real browser (assistant-sessions WU 4A2,
 * FR-01.10). An assistant's Claude Code session that stopped before its task
 * was done is recorded on the task row (`assistantSession.interruptedAt`).
 * The board card shows an "interrupted" chip next to the assistant's pill and
 * the inbox lists a notice that says it is not started again by itself.
 *
 * No Claude Code runs here: the record is written to the isolated
 * sdk-sessions.json the way another WebUI server's start route (or its boot
 * pass) would, and an allowed PATCH makes the running server's store merge
 * it in (same pattern as claim-chip-filter.spec.ts). leadwright.json lives
 * under the isolated stack's temp HOME and is removed after each test.
 */
const LEADS_ROOT = guardedLeadsRoot();
const STATE_PATH = assertTempPath(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE));

async function seedInterruptedSession(request: import("@playwright/test").APIRequestContext, taskId: string, assistant: string): Promise<void> {
  const startedAt = new Date(Date.now() - 60 * 60_000).toISOString();
  patchStoreRow(taskId, {
    claimedBy: assistant,
    claimedAt: startedAt,
    state: "awaiting_external_start",
    launchedAt: startedAt,
    assistantSession: {
      runId: "e2e-run-1",
      assistant,
      mode: "start",
      startedAt,
      owner: { pid: 1, instance: "another-webui-server" },
      interruptedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      interruptReason: "owner_gone",
    },
  });
  const res = await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { tags: [] } });
  if (!res.ok()) throw new Error(`seedInterruptedSession: trigger PATCH -> HTTP ${res.status()} - ${await res.text()}`);
}

test.describe("Interrupted assistant session (WU 4A2)", () => {
  let project: SeededProject;
  const taskIds: string[] = [];

  test.beforeEach(async ({ request }) => {
    project = await seedProject(request, { name: "assistant-session-interrupted" });
    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(STATE_PATH, leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" } }), "utf8");
  });

  test.afterEach(async ({ request }) => {
    removeLeadsPath(STATE_PATH);
    for (const id of taskIds) await cleanupTask(request, id);
    taskIds.length = 0;
    await cleanupProject(request, project);
  });

  // @covers FR-01.10
  test("the board card shows the session as interrupted and the inbox says it is not started again by itself", async ({ page, request }) => {
    const task = await seedTask(request, { title: "Weekly content plan", projectId: project.projectId });
    const plain = await seedTask(request, { title: "Ordinary task", projectId: project.projectId });
    taskIds.push(task.taskId, plain.taskId);
    await seedInterruptedSession(request, task.taskId, "planner");

    await setActiveProject(page, project.projectId);
    await page.goto("/");
    await expect(page.getByTestId(`task-card-${task.taskId}`)).toBeVisible();
    await expect(page.getByTestId(`task-card-assistant-${task.taskId}`)).toBeVisible();
    await expect(page.getByTestId(`task-card-session-interrupted-${task.taskId}`)).toHaveText("interrupted");
    await expect(page.getByTestId(`task-card-session-interrupted-${plain.taskId}`)).toHaveCount(0);

    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-page")).toBeVisible();
    const card = page.getByTestId(`inbox-card-as-${task.taskId}`);
    await expect(card).toBeVisible({ timeout: 25_000 });
    await expect(card).toContainText(/session for "Weekly content plan" was interrupted/);
    await expect(card).toContainText(/not started again by itself/);
  });

  // @covers FR-01.10
  test("the ordinary launch of an interrupted assistant task is refused: it starts only through its start route", async ({ request }) => {
    const task = await seedTask(request, { title: "Assistant task", projectId: project.projectId });
    taskIds.push(task.taskId);
    await seedInterruptedSession(request, task.taskId, "planner");
    const res = await request.post(apiUrl(`/api/external/tasks/${task.taskId}/launch`), { data: {} });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe("assistant_task_uses_start_route");
  });
});
