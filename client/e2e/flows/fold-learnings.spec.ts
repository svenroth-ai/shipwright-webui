/*
 * Fold learnings — real-browser smoke (FR-01.71, assistant-sessions WU 10).
 * Runs through the isolated stack (npm run test:e2e), which points HOME at a
 * fresh temp dir; `~/.claude/leads/leadwright.json` and the learnings file are
 * this file's own fixtures, seeded/removed per test — never the operator's
 * real leads.
 *
 * The isolated stack configures no Leadwright checkout, so the server answers
 * the list and fold POSTs with 503 leadwright_not_configured. The first test
 * proves that real path (the file read-only, Fold off with the reason); the
 * second answers the two CLI-backed POSTs in the browser to show the pending
 * state and the folded list in a real page. The CLI round trip itself is the
 * gated real-CLI test (server org-learnings.leadwright.test.ts).
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const LINES = ["- 2026-11-01: a post says what you gain", "- 2026-11-02: short hooks win", "- 2026-11-03: one call to action"];

function writeState(withReminder: boolean) {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" } }));
  if (withReminder) {
    doc.items = { "lf-planner": { rev: 1, kind: "learning_fold", assistant: "planner", ref: "learnings.md", at: "2026-12-01T08:00:00Z", state: "open" } };
  }
  mkdirSync(path.join(LEADS_ROOT, "planner"), { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
  writeFileSync(path.join(LEADS_ROOT, "planner", "learnings.md"), `${LINES.join("\n")}\n`, "utf8");
}

function listView(folded: boolean) {
  return {
    lines: LINES.map((text, i) => ({ line: i + 1, text, folded, valid: true })),
    unfolded: folded ? 0 : LINES.length,
    listHash: folded ? "fedcba9876543210" : "0123456789abcdef",
    remind: false,
  };
}

test.describe("Fold learnings (assistant-sessions WU 10)", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("the Inbox reminds with a link to the assistant; without Leadwright's CLI the page shows the file read-only and Fold is off", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState(true);
    await page.goto("/inbox");
    const reminder = page.getByTestId("inbox-fold-reminder-planner");
    await expect(reminder).toContainText("Content planner has learned five or more things");
    await page.getByTestId("inbox-fold-reminder-open-planner").click();
    await expect(page).toHaveURL(/\/org\/assistants\/planner$/);
    await expect(page.getByTestId("assistant-learned-list-error")).toContainText("not configured");
    await expect(page.getByText("short hooks win")).toBeVisible();
    await expect(page.getByTestId("assistant-fold")).toBeDisabled();
  });

  // @covers FR-01.71
  test("Fold says Leadwright is working, then the list reads folded", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState(false);
    let folded = false;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/org/leads/planner/learnings/list", (route) => route.fulfill({ json: listView(folded) }));
    await page.route("**/api/org/leads/planner/learnings/fold", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ listHash: "0123456789abcdef" });
      await held;
      folded = true;
      await route.fulfill({ json: listView(true) });
    });
    await page.goto("/org/assistants/planner");
    const learned = page.getByTestId("assistant-learned");
    await expect(learned.getByText("3 not folded yet")).toBeVisible();
    const fold = page.getByTestId("assistant-fold");
    await fold.click();
    await expect(fold).toHaveText("Folding…");
    await expect(fold).toHaveAttribute("aria-busy", "true");
    release();
    await expect(learned.getByText("all folded")).toBeVisible();
    await expect(page.getByTestId("assistant-learned-folded-3")).toBeVisible();
    await expect(page.getByTestId("assistant-fold-done")).toContainText("Folded 3 lines");
    await expect(page.getByTestId("inbox-fold-reminders")).toHaveCount(0);
  });
});
