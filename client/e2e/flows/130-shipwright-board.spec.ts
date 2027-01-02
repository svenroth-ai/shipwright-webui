/*
 * 130-shipwright-board.spec.ts — the board of a Shipwright 2.0 project (FR-01.01,
 * FR-01.33). Real browser, real server, a real `python -m sw status --json` run
 * against a stub `sw.py` in a temporary project.
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const change = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  intent: `Intent of ${id}`,
  next_step: "implement",
  reason: "Commit the implementation",
  stop: null,
  open_decisions: [],
  delivery: { status: "not delivered", date: null, revision: null },
  unavailable: null,
  ...over,
});

const STATUS = {
  schema_version: 1,
  changes: [
    change("shipped", {
      next_step: "Delivered",
      delivery: { status: "delivered", date: "2026-12-20T10:00:00+01:00", revision: "abc1234def" },
    }),
    change("building-the-test-view"),
    change("needs-an-answer", { next_step: "clarify", question: { question: "Which way?", answer_kind: "decision" } }),
    change("blocked-by-a-check", { next_step: "stop", stop: "Review rejected", reason: "Review rejected" }),
  ],
  campaigns: [
    {
      id: "first-campaign",
      reason: null,
      changes: [
        { id: "a", intent: "First member", depends_on: [], state: "delivered", stop: null, unavailable: null },
        { id: "b", intent: "Second member", depends_on: ["a"], state: "can start now", stop: null, unavailable: null },
      ],
    },
  ],
};

test.describe("Board of a Shipwright 2.0 project", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-board-");
    await fs.writeFile(path.join(repo, "status.json"), JSON.stringify(STATUS));
    await fs.writeFile(path.join(repo, "sw.py"), 'print(open("status.json", encoding="utf-8").read())\n');
    const res = await request.post("/api/projects", { data: { name: "Board Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.01
  // @covers FR-01.33
  test("shows changes and campaigns with the existing card, without launch actions", async ({ page }) => {
    await page.goto(`/?view=board&projectId=${projectId}`);
    const card = (id: string) => page.getByTestId(`task-card-sw:${projectId}:${id}`);
    await expect(card("shipped")).toBeVisible({ timeout: 30_000 });
    await expect(card("shipped")).toHaveAttribute("data-task-state", "done");
    await expect(card("building-the-test-view")).toHaveAttribute("data-task-state", "active");
    await expect(card("needs-an-answer")).toContainText("Waiting");
    await expect(card("blocked-by-a-check")).toContainText("Blocked");
    // Its one button is the card menu (spec 133).
    await expect(card("blocked-by-a-check").getByRole("button")).toHaveCount(1);
    await expect(card("blocked-by-a-check").getByRole("button", { name: "Task actions" })).toBeVisible();

    await card("building-the-test-view").click();
    // A 2.0 card opens the change's task page.
    await expect(page).toHaveURL(new RegExp(`/tasks/sw:${projectId}:building-the-test-view$`));
    await page.goto(`/?view=board&projectId=${projectId}`);

    const lane = page.getByTestId("task-board-campaigns-lane");
    await expect(lane).toContainText("first-campaign");
    await lane.getByTestId("campaign-strip-first-campaign").getByRole("button").first().click();
    await expect(page.getByTestId("campaign-step-b")).toContainText("Second member");
    await expect(lane.getByRole("button", { name: /launch|start/i })).toHaveCount(0);
  });
});
