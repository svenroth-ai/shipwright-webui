/*
 * 136-shipwright-logbook.spec.ts — the Ship's Log and the project card of a
 * Shipwright 2.0 project list its delivered changes (FR-01.59, FR-01.60). Real
 * browser, server and status command (a small stand-in sw.py with invented changes).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { makeTaskCwd, cleanupCwd } from "../helpers/task-fixture";

const change = (id: string, date: string | null, over: Record<string, unknown> = {}) => ({
  id,
  title: `Invented ${id}`,
  intent: `Intent of ${id}`,
  next_step: date ? "Delivered" : "implement",
  reason: null,
  stop: null,
  open_decisions: [],
  fix: false,
  delivery: { status: date ? "delivered" : "not delivered", date, revision: date ? "abc1234def" : null },
  evidence: { revision: "r", result: "verified", passed: 3, failed: 0 },
  observed_impact: ["FR-01.01/AC1"],
  unavailable: null,
  ...over,
});

const STATUS = {
  schema_version: 1,
  changes: [
    change("older-change", "2026-12-20T10:00:00Z", { reviews: null }),
    change("newer-repair", "2026-12-21T10:00:00Z", {
      fix: true,
      reviews: [
        { step: "review-code", verdict: "approved" },
        { step: "review-doubt", verdict: "approved" },
      ],
    }),
    change("open-change", null),
    // Several hundred, as a real project has: the card's bars must stay visible.
    ...Array.from({ length: 300 }, (_, i) => change(`filler-${i}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString())),
  ],
};

test.describe("Ship's Log of a Shipwright 2.0 project", () => {
  let repo = "";
  let projectId = "";

  test.beforeEach(async ({ request }) => {
    repo = await makeTaskCwd("iterate-e2e-sw-logbook-");
    writeFileSync(path.join(repo, "sw.py"), `print(${JSON.stringify(JSON.stringify(STATUS))})\n`);
    const res = await request.post("/api/projects", { data: { name: "Logbook Repo", path: repo, profile: "custom" } });
    projectId = ((await res.json()) as { data: { id: string } }).data.id;
    await request.patch(`/api/projects/${projectId}`, { data: { settings: { shipwrightVersion: "2.0" } } });
  });

  test.afterEach(async ({ request }) => {
    if (projectId) await request.delete(`/api/projects/${projectId}`);
    projectId = "";
    await cleanupCwd(repo);
  });

  // @covers FR-01.59
  // @covers FR-01.60
  test("lists the delivered changes in the card and the logbook", async ({ page }) => {
    await page.goto("/projects");
    await expect(page.getByTestId(`projects-card-${projectId}-stats`)).toContainText("302 runs", { timeout: 30_000 });
    const bar = await page.getByTestId(`projects-card-${projectId}`).getByTestId("lc-spark").locator("i").last().boundingBox();
    expect(bar?.width).toBeGreaterThan(0);

    await page.goto(`/projects/${projectId}/log`);
    const rows = page.locator('[data-testid^="shipslog-entry-"]');
    await expect(rows).toHaveCount(302, { timeout: 30_000 });
    await expect(rows.first()).toContainText("Invented newer-repair");
    await expect(rows.first()).toContainText("bug");
    const review = (id: string) => page.getByTestId(`shipslog-gates-${id}`).locator(".lb-gate").first();
    await expect(review("newer-repair")).toHaveAttribute("data-state", "pass");
    await expect(review("newer-repair")).toHaveAttribute("title", "review: pass (Code review: approved, Doubt review: approved)");
    await expect(review("older-change")).toHaveAttribute("title", "review: unknown");
    await expect(page.getByTestId("shipslog-graduation")).toHaveCount(0);

    await page.getByTestId("shipslog-entry-older-change").click();
    await expect(page).toHaveURL(new RegExp(`/tasks/${encodeURIComponent(`sw:${projectId}:older-change`)}`));
    await expect(page.getByText("Invented older-change").first()).toBeVisible();
  });
});
