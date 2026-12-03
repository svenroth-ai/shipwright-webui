/*
 * A watcher's proposed answer in the Inbox, and the Watched by control - real-browser check (FR-01.71,
 * assistant-sessions WU 12, AS-6 / AS-19). Runs through the isolated stack (npm run test:e2e): HOME is a fresh temp
 * dir and `<leads>/leadwright.json` is this file's own fixture, seeded and removed per test. The isolated stack runs
 * no Leadwright CLI and no session, so the items list is answered in the browser (as the messages flow does); the
 * server projection, the CLI round trip and the transcript check are the server's own tests (org-watch.test.ts).
 *
 * What only a browser can show: at 375 px the item reads "Proposed: <answer>", its question line is the target of the
 * row's aria-describedby, Approve / Decline / Discuss are visible, a watcher that does not act says up front that
 * Approve does not send, an answered question shows no buttons, and pressing Approve calls the approve route and
 * touches no session.
 */
import { test, expect } from "@playwright/test";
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
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher())] } }));
    let approved = 0;
    await page.route("**/api/org/items/item-w/approve", (route) => {
      approved++;
      return route.fulfill({ json: { id: "item-w", kind: "watcher_answer", state: "approved", result: null, outputStatus: null } });
    });
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-title-item-w")).toHaveText("Proposed: Keep it one release.");
    const row = page.getByTestId("inbox-assistant-item-item-w");
    const describedBy = await row.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`[id="${describedBy}"]`)).toContainText("Keep the old flag?");
    for (const verb of ["approve", "decline", "discuss"]) await expect(page.getByTestId(`inbox-assistant-item-actions-item-w-${verb}`)).toBeVisible();
    await page.getByTestId("inbox-assistant-item-actions-item-w-approve").click();
    await expect.poll(() => approved).toBe(1);
    expect(sessionTraffic).toEqual([]);
  });

  // @covers FR-01.71
  test("a watcher that only proposes says Approve does not send", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher({ stage: "proposes" }))] } }));
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-actions-item-w-note")).toContainText("approving does not send this answer");
  });

  // @covers FR-01.71
  test("a question answered in the terminal shows Already answered and no buttons", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.route("**/api/org/assistant-items", (route) => route.fulfill({ json: { items: [item(watcher({ question: "gone", questionText: null }))] } }));
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-assistant-item-title-item-w")).toHaveText("Already answered in the terminal, nothing sent");
    await expect(page.getByTestId("inbox-assistant-item-actions-item-w-approve")).toHaveCount(0);
    await expect(page.getByTestId("inbox-assistant-item-actions-item-w-decline")).toHaveCount(0);
    await expect(page.getByTestId("inbox-assistant-item-actions-item-w-discuss")).toHaveCount(0);
  });
});
