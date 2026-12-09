/*
 * Org page tree, inactive and archived assistants — real-browser smoke
 * (FR-01.71, assistant-sessions WU 14A, AS-8 / AS-18). Runs through the
 * isolated stack (npm run test:e2e), which points HOME at a fresh temp dir;
 * `~/.claude/leads/leadwright.json` is this file's own fixture, seeded and
 * removed per test — never the operator's real leads.
 *
 * The isolated stack configures no Leadwright checkout, so Restore's preview
 * answers 503 leadwright_not_configured here: the row must show the pending
 * state and then name that in plain words. The real preview / restore round
 * trip against Leadwright's own CLI is covered by the route tests and the
 * iterate's probes.
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();

function writeState() {
  const doc = JSON.parse(
    leadwrightStateJson({
      planner: { name: "Content planner", stage: "proposes" },
      researcher: { name: "Content researcher", reports_to: "planner", status: "inactive" },
      writer: { name: "Content writer", reports_to: "planner", stage: "acts" },
      old: { name: "Old publisher", stage: "acts" },
    }),
  );
  // The writer waits for the researcher's approved output; the old publisher is archived.
  doc.assistants.writer.wake = { event: { type: "output_approved", from: "researcher" } };
  doc.assistants.old.status = "archived";
  doc.assistants.old.statusBeforeArchive = "active";
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

const node = (page: import("@playwright/test").Page, id: string) => page.locator(`[data-testid="org-chart-node"][data-assistant="${id}"]`);

test.describe("Org page tree and archived assistants (assistant-sessions WU 14A)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("draws who steers whom under you; an inactive assistant is grey and dashed, and its subscriber says so", async ({ page }) => {
    await page.goto("/org");
    const chart = page.getByTestId("org-chart");
    await expect(chart.getByTestId("org-chart-you")).toContainText("You");
    await expect(page.getByTestId("org-chart-node")).toHaveCount(3);
    await expect(node(page, "old")).toHaveCount(0);

    const researcher = node(page, "researcher");
    await expect(researcher).toHaveClass(/is-off/);
    expect(await researcher.evaluate((el) => getComputedStyle(el).borderStyle)).toBe("dashed");
    await expect(researcher.getByTestId("org-chart-node-state")).toHaveText("inactive");
    await expect(node(page, "writer").getByTestId("org-chart-node-line")).toHaveText("Wakes on an inactive assistant");
    await expect(node(page, "planner").getByTestId("org-chart-node-stage")).toHaveText("proposes");

    // The tree sits on the light grey surface (--g100 = #F5F5F4).
    // iterate-2026-12-08-7-org: the tree stands on the dark Org panel, its nodes are light cards.
    await expect(chart).toHaveClass(/org-panel/);
    await expect(chart.getByTestId("org-chart-you")).toHaveCSS("background-color", "rgb(255, 255, 255)");

    await node(page, "writer").click();
    await expect(page).toHaveURL(/\/org\/assistants\/writer$/);
  });

  // @covers FR-01.71
  test("lists the archived assistant behind its link; Restore shows a pending state, then names why it cannot run here", async ({ page }) => {
    await page.goto("/org");
    const link = page.getByTestId("org-archived-link");
    await expect(link).toHaveText("1 archived assistant");
    await link.click();
    const row = page.locator('[data-testid="org-archived-row"][data-assistant="old"]');
    await expect(row).toContainText("Old publisher");
    await expect(row).toContainText("acts");

    await row.getByTestId("org-archived-restore").click();
    await expect(row.getByTestId("org-archived-restore-error")).toContainText("not configured");
    await expect(page.getByTestId("org-restore-confirm")).toHaveCount(0);
    await expect(node(page, "old")).toHaveCount(0);
  });

  // @covers FR-01.71
  test("with no state file the page shows the named not-set-up state, never an empty chart", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    await page.goto("/org");
    await expect(page.getByTestId("org-page-not-installed")).toBeVisible();
    await expect(page.getByTestId("org-chart")).toHaveCount(0);
    await expect(page.getByTestId("org-archived-link")).toHaveCount(0);
  });
});
