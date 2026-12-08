/*
 * A watcher's proposed answer in the Inbox, and the Watched by control - real-browser check (FR-01.71,
 * assistant-sessions WU 12, AS-6 / AS-19). Runs through the isolated stack (npm run test:e2e): HOME is a fresh temp
 * dir and `<leads>/leadwright.json` is this file's own fixture, seeded and removed per test. The isolated stack runs
 * no Leadwright CLI and no session, so the items list is answered in the browser (as the messages flow does); the
 * server projection, the CLI round trip and the transcript check are the server's own tests (org-watch.test.ts).
 *
 * What only a browser can show: at 375 px the item reads "Proposed: <answer>", it sits indented right under the
 * session row of the question it answers in that project's group (WU 12 rework, mockup 01-inbox ax-pair) and its
 * aria-describedby names that question, Approve / Decline / Discuss are visible, a watcher that does not act says up
 * front that Approve does not send, an answered proposal is gone from the Inbox, a proposal whose session has no row is
 * a plain row naming the session, and pressing Approve calls the approve route and touches no session. The board (the
 * task, its project and the session's question) is answered in the browser too.
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const AT = "2026-12-03T10:00:00Z";

function writeState() {
  const doc = JSON.parse(leadwrightStateJson({ watcher: { name: "Campaign assistant", stage: "acts" } }));
  doc.items = { "item-w": { rev: 1, kind: "watcher_answer", assistant: "watcher", ref: "turn-1", sessionTaskId: "task-7", at: AT, state: "open", reason: "a watcher proposes; proposed answer: Keep it one release." } };
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

const watcher = (over: Record<string, unknown> = {}) => ({ stage: "acts", form: "answer", proposedAnswer: "Keep it one release.", why: "a watcher proposes", question: "open", questionText: "Keep the old flag?", sessionTitle: "Weekly plan", ...over });
const item = (w: Record<string, unknown>) => ({ itemId: "item-w", kind: "watcher_answer", assistantId: "watcher", assistantName: "Campaign assistant", at: AT, reason: null, outputName: null, sessionTaskId: "task-7", messageText: null, messageToName: null, watcher: w });

const SESSION = "7c1b2a3d-7777-4777-8777-777777777777";
const PROJECTS = [{ id: "proj-a", name: "Shipwright", path: "C:/tmp/a", profile: "generic", status: "active", lastActive: AT, createdAt: AT }];
const TASK = { taskId: "task-7", sessionUuid: SESSION, cwd: "C:/tmp", pluginDirs: [], title: "Weekly plan", projectId: "proj-a", state: "idle", createdAt: AT, launchedAt: AT, inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 } };
const QUESTION = { kind: "text_question", taskId: "task-7", sessionUuid: SESSION, taskTitle: "Weekly plan", questionId: "q-7", questionText: "Keep the old flag?", bestEffort: true };

/** The board: task-7 in project Shipwright; with `withRow` its session asks a question in the Inbox. */
async function board(page: Page, { withRow }: { withRow: boolean }) {
  await page.route("**/api/projects", (r) => r.fulfill({ json: { data: PROJECTS } }));
  await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [TASK] } }));
  await page.route("**/api/external/inbox", (r) => r.fulfill({ json: { items: withRow ? [QUESTION] : [] } }));
}

test.describe("A watcher's proposed answer (assistant-sessions WU 12)", () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("the item reads Proposed with the answer, is linked to its question, and Approve touches no session", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    const sessionTraffic: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/terminal") || r.url().includes("/answer")) sessionTraffic.push(r.url());
    });
    await board(page, { withRow: true });
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher())] } }));
    let approved = 0;
    await page.route("**/api/org/items/item-w/approve", (route) => {
      approved++;
      return route.fulfill({ json: { id: "item-w", kind: "watcher_answer", state: "approved", result: null, outputStatus: null } });
    });
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-title-item-w")).toHaveText("Proposed: Keep it one release.");
    const row = page.getByTestId("inbox-assistant-item-item-w");
    await expect(row).toHaveAttribute("data-placement", "pair");
    // In the project's group, right under the question row, indented, and described by that question.
    const group = page.getByTestId("inbox-project-group-proj-a");
    await expect(group.getByTestId("inbox-assistant-item-item-w")).toHaveCount(1);
    await expect(page.getByTestId("inbox-assistant-items-group")).toHaveCount(0);
    const order = await group.locator('[role="listitem"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(order).toEqual(["inbox-card-q-7", "inbox-assistant-item-item-w"]);
    const question = await page.getByTestId("inbox-card-q-7").boundingBox();
    const pair = await row.boundingBox();
    // iterate-2026-12-08-5-inbox: the card keeps the list's width (prototype); its content is indented.
    const questionTitle = await page.getByTestId("inbox-row-title-q-7").boundingBox();
    const pairTitle = await page.getByTestId("inbox-assistant-item-title-item-w").boundingBox();
    expect(pairTitle!.x).toBeGreaterThan(questionTitle!.x + 10);
    expect(pair!.y).toBeGreaterThan(question!.y);
    const describedBy = await row.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText("Keep the old flag?");
    await row.getByTestId("inbox-row-item-w-more").click(); // iterate-2026-12-08-5-inbox: phone width
    for (const verb of ["approve", "decline", "discuss"]) await expect(page.getByTestId(`inbox-row-item-w-menu-${verb}`)).toBeVisible();
    await page.getByTestId("inbox-row-item-w-menu-approve").click();
    await expect.poll(() => approved).toBe(1);
    expect(sessionTraffic).toEqual([]);
  });

  // @covers FR-01.71
  test("a watcher that only proposes says Approve does not send", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await board(page, { withRow: true });
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher({ stage: "watches" }))] } }));
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-actions-item-w-note")).toContainText("pproving sends this answer only if");
  });

  // @covers FR-01.71
  test("a proposal whose question was answered is not in the Inbox at all, nor counted", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await board(page, { withRow: false });
    // A second, open proposal in the same response proves the response was applied before the absence is checked.
    const control = { ...item(watcher()), itemId: "item-c" };
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher({ question: "gone", questionText: null })), control] } }));
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-item-c")).toBeVisible();
    await expect(page.getByTestId("inbox-assistant-item-item-w")).toHaveCount(0);
    await expect(page.getByTestId("inbox-header-count")).toHaveText("(1 open)");
  });

  // @covers FR-01.71
  test("a proposal whose session has no row is a plain row in the project's group that names the session", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await board(page, { withRow: false });
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher())] } }));
    await page.goto("/inbox");
    const row = page.getByTestId("inbox-project-group-proj-a").getByTestId("inbox-assistant-item-item-w");
    await expect(row).toHaveAttribute("data-placement", "plain");
    const describedBy = await row.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${describedBy}"]`)).toContainText('The session "Weekly plan"');
    await row.getByTestId("inbox-row-item-w-more").click(); // iterate-2026-12-08-5-inbox: phone width
    for (const verb of ["approve", "decline", "discuss"]) await expect(page.getByTestId(`inbox-row-item-w-menu-${verb}`)).toBeVisible();
  });

  // @covers FR-01.71
  test("a proposal for a task not on the board is a plain row in Unassigned that names the session", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.route("**/api/projects", (r) => r.fulfill({ json: { data: PROJECTS } }));
    await page.route("**/api/external/tasks*", (r) => r.fulfill({ json: { tasks: [] } }));
    await page.route("**/api/external/inbox", (r) => r.fulfill({ json: { items: [] } }));
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher())] } }));
    await page.goto("/inbox");
    const row = page.getByTestId("inbox-project-group-unassigned").getByTestId("inbox-assistant-item-item-w");
    await expect(row).toHaveAttribute("data-placement", "plain");
    const describedBy = await row.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${describedBy}"]`)).toContainText('The session "Weekly plan"');
    await row.getByTestId("inbox-row-item-w-more").click();
    await expect(page.getByTestId("inbox-row-item-w-menu-discuss")).toBeEnabled();
  });
});
