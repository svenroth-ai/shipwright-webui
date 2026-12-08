/*
 * A work session an assistant started, in a real browser (FR-01.82), on the
 * isolated stack. No test may start Claude Code, so the task list's two session
 * fields are added in the browser; the drag, the dialog, /close and the proposal
 * list are the real server and the real page.
 */
import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { seedLocalStorage } from "../helpers/fixtures";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();

async function asWorkSession(page: Page, taskId: string) {
  await page.route(/\/api\/external\/tasks(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { tasks: Array<Record<string, unknown>> };
    for (const task of body.tasks) {
      if (task.taskId !== taskId || task.state === "done") continue;
      task.assistantWork = { assistant: "planner", startedAt: "2026-12-07T08:00:00Z", spawnedAt: "2026-12-07T08:00:01Z" };
      task.assistantWorkSession = "waiting_for_you";
    }
    await route.fulfill({ response, json: body });
  });
  await page.route(new RegExp(`/api/external/tasks/${taskId}$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = (await response.json()) as { task: Record<string, unknown> };
    if (body.task.state !== "done") {
      body.task.assistantWork = { assistant: "planner", startedAt: "2026-12-07T08:00:00Z", spawnedAt: "2026-12-07T08:00:01Z" };
      body.task.assistantWorkSession = "running";
    }
    await route.fulfill({ response, json: body });
  });
}

async function dragToDone(page: Page, taskId: string) {
  const from = await page.getByTestId(`task-card-draggable-${taskId}`).boundingBox();
  const to = await page.getByTestId("column-done").boundingBox();
  if (!from || !to) throw new Error("drag: missing bounding box");
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 14, from.y + 20, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(to.height / 2, 120), { steps: 12 });
  await page.mouse.up();
  // dnd-kit swallows clicks for 50 ms after a drop; no person is that fast.
  await page.waitForTimeout(150);
}

// @covers FR-01.82
test("a waiting work card offers its terminal, and Done asks before it ends the session", async ({ page, request }) => {
  const title = `work-card-${Date.now()}`;
  const created = await request.post("/api/external/tasks", { data: { title, cwd: process.cwd(), projectId: "unassigned" } });
  expect(created.ok()).toBeTruthy();
  const { taskId } = ((await created.json()) as { task: { taskId: string } }).task;
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes(taskId)) posts.push(r.url().split(`${taskId}/`)[1]);
  });
  try {
    await asWorkSession(page, taskId);
    await seedLocalStorage(page, { "webui.activeProjectId": "unassigned" });
    await page.goto("/");
    const card = page.getByTestId(`task-card-${taskId}`);
    await expect(card.getByTestId(`task-card-session-waiting-${taskId}`)).toHaveText("Waiting for you");
    await expect(card.getByTestId("open-work-terminal")).toBeVisible();
    await expect(page.getByTestId(`task-card-launch-${taskId}`)).toHaveCount(0);

    // Keyboard: Enter on the button opens the terminal, not just the task.
    await card.getByTestId("open-work-terminal").press("Enter");
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}`));
    await expect(page.getByTestId("embedded-terminal")).toBeVisible();
    // On the task's own page the button switches to the terminal every time.
    for (let round = 0; round < 2; round += 1) {
      await page.getByTestId("mission-tab-mission").click();
      await expect(page.getByTestId("embedded-terminal")).toBeHidden();
      await page.getByTestId("open-work-terminal").click();
      await expect(page.getByTestId("embedded-terminal")).toBeVisible();
    }
    await page.goto("/");

    await dragToDone(page, taskId);
    await expect(page.getByTestId("confirm-end-session-dialog")).toBeVisible();
    await page.getByTestId("confirm-end-session-cancel").click();
    await expect(page.getByTestId("confirm-end-session-dialog")).toHaveCount(0);
    await expect(page.getByTestId("column-draft")).toContainText(title);
    expect(posts).toEqual([]);

    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-close-${taskId}`).click();
    await page.getByTestId("confirm-end-session-cancel").click();
    expect(posts).toEqual([]);

    await dragToDone(page, taskId);
    const closed = page.waitForResponse((r) => r.url().includes(`${taskId}/close`));
    await page.getByTestId("confirm-end-session-confirm").click();
    expect((await closed).ok()).toBeTruthy();
    await expect(page.getByTestId("column-done")).toContainText(title);
    expect(posts).toEqual(["close"]);
    const after = (await (await request.get(`/api/external/tasks/${taskId}`)).json()) as { task: { state: string } };
    expect(after.task.state).toBe("done");
  } finally {
    await request.delete(`/api/external/tasks/${taskId}`).catch(() => undefined);
  }
});

const COMMAND = "/shipwright-iterate --autonomous Check every handler for a missing timeout.";
const PROJECT = "C:/work/sample";

function writeProposals() {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" } }));
  const sha256 = createHash("sha256").update(`iterate\n${PROJECT}\n${COMMAND}`, "utf8").digest("hex");
  const at = "2026-12-07T08:00:00Z";
  doc.items = {};
  doc.runtime = { requests: {} };
  for (const [item, reason] of [["item-ok", `Start a work session\n${COMMAND}`], ["item-bad", "Start a harmless session"]]) {
    const requestId = `req-${item}`;
    doc.items[item] = { rev: 1, kind: "task_proposal", assistant: "planner", at, ref: requestId, reason, state: "open", answerLength: COMMAND.length, answerSha256: sha256 };
    doc.runtime.requests[requestId] = { kind: "task_create", assistant: "planner", sessionTaskId: "wake-1", at, state: "proposed", title: "Timeouts", text: COMMAND, item, work: { kind: "iterate", project: PROJECT, sha256 } };
  }
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc), "utf8");
}

test.describe("a work proposal in the Inbox", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.82
  test("reads Start session with its text once, and cannot be approved when it does not match", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeProposals();
    await page.goto("/inbox");
    const good = page.getByTestId("inbox-assistant-item-item-ok");
    await expect(good).toBeVisible();
    expect((await good.innerText()).split(COMMAND).length - 1).toBe(1);
    await good.hover(); // iterate-2026-12-08-5-inbox: the buttons show on the row under the pointer
    await expect(good.getByRole("button", { name: "Approve: Start session" })).toBeEnabled();
    const bad = page.getByTestId("inbox-assistant-item-item-bad");
    await bad.hover();
    await expect(bad.getByRole("button", { name: "Approve: Start session" })).toBeDisabled();
    await expect(bad).toContainText("could not be checked");
  });
});
