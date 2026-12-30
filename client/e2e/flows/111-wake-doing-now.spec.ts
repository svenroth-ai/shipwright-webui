/*
 * Wake sessions under "Doing now" — real-browser smoke (FR-01.78, wake-session WU 4).
 * Runs through the isolated stack (npm run test:e2e): HOME is a fresh temp dir and the
 * leadwright.json this file seeds is its own fixture, removed after each test.
 * The wake task list is answered by the browser's route layer (the isolated stack has no
 * Leadwright daemon to create wake tasks with its token); the server's own hiding of wake
 * tasks and its create/close gates are covered by the route tests.
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const now = Date.now();
const wake = (over: Record<string, unknown>) => ({
  taskId: "w",
  sessionUuid: "00000000-0000-4000-8000-000000000000",
  title: "planner wakes",
  state: "draft",
  leadTaskKind: "wake",
  idempotencyKey: "wake:planner:x",
  createdAt: new Date(now - 60 * 60_000).toISOString(),
  ...over,
});

test.describe("Assistant page: wake sessions (FR-01.78)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" } }));
    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.78
  test("a running wake shows with a terminal link, a stuck one as stuck, a done one not at all", async ({ page }) => {
    await page.route("**/api/external/tasks?kind=wake", (route) =>
      route.fulfill({
        json: {
          tasks: [
            wake({ taskId: "run-1", liveSession: true, createdAt: new Date(now - 60_000).toISOString() }),
            wake({ taskId: "lost-1" }),
            wake({ taskId: "done-1", state: "done", liveSession: true }),
            wake({ taskId: "other-1", idempotencyKey: "wake:writer:x", liveSession: true }),
          ],
        },
      }),
    );
    await page.goto("/org/assistants/planner");
    await page.locator("summary").filter({hasText:"Activity history"}).click();
    const now_ = page.getByTestId("assistant-wake-now");
    await expect(now_).toBeVisible();
    await expect(now_.getByTestId("assistant-wake-run-1")).toHaveAttribute("data-status", "running");
    await expect(now_.getByTestId("assistant-wake-terminal-run-1")).toHaveAttribute("href", "/tasks/run-1");
    await expect(now_.getByTestId("assistant-wake-lost-1")).toHaveAttribute("data-status", "stuck");
    await expect(now_.getByTestId("assistant-wake-lost-1")).toContainText("stuck");
    await expect(now_.getByTestId("assistant-wake-done-1")).toHaveCount(0);
    await expect(now_.getByTestId("assistant-wake-other-1")).toHaveCount(0);
  });

  // @covers FR-01.78
  test("without a wake task the sheet shows no wake line and the board is unaffected", async ({ page }) => {
    await page.route("**/api/external/tasks?kind=wake", (route) => route.fulfill({ json: { tasks: [] } }));
    await page.goto("/org/assistants/planner");
    await expect(page.getByTestId("assistant-doing-now")).toBeVisible();
    await expect(page.getByTestId("assistant-wake-now")).toHaveCount(0);
  });
});
