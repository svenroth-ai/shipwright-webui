/*
 * Approvals, the Inbox's assistant items and the trust switch — real-browser
 * smoke (FR-01.71, assistant-sessions WU 6). Runs through the isolated stack
 * (npm run test:e2e): HOME is a fresh temp dir, and `<leads>/leadwright.json`
 * is this file's own fixture, seeded and removed per test.
 *
 * The isolated stack configures no Leadwright checkout, so the trust POST is
 * answered 503 by the real server (second test: the refusal is said); the
 * third test answers it in the browser to show the working state and
 * Leadwright's warning. The CLI round trips are the gated real-CLI test
 * (server org-approvals.leadwright.test.ts).
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const AT = "2026-12-02T10:00:00Z";

function writeState() {
  const doc = JSON.parse(leadwrightStateJson({ planner: { name: "Content planner", stage: "proposes" }, writer: { name: "Content writer", stage: "acts", reports_to: "planner" } }));
  doc.assistants.writer.approver = "planner";
  doc.outputs = { "out-1": { rev: 2, assistant: "writer", name: "Week 49 plan", ref: "plans/week-49.md", status: "proposed", at: AT } };
  doc.items = { "item-1": { rev: 1, kind: "output_approval", assistant: "writer", ref: "out-1", at: AT, state: "open" } };
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

test.describe("Approvals and trust (assistant-sessions WU 6)", () => {
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("the Inbox lists an open item with a link to its assistant, counted as open", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.goto("/inbox");
    const row = page.getByTestId("inbox-assistant-item-item-1");
    await expect(row).toContainText("Content writer proposes Week 49 plan for your approval.");
    await expect(page.getByTestId("inbox-header-count")).toContainText("(1 open)");
    await page.getByTestId("inbox-assistant-item-open-item-1").click();
    await expect(page).toHaveURL(/\/org\/assistants\/writer$/);
    await expect(page.getByTestId("assistant-trust-switch")).toHaveAttribute("aria-checked", "false");
  });

  // @covers FR-01.71
  test("without Leadwright's CLI the trust switch says why it did not switch", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    await page.goto("/org/assistants/writer");
    await page.getByTestId("assistant-trust-switch").click();
    await expect(page.getByTestId("assistant-trust-error")).toBeVisible();
    await expect(page.getByTestId("assistant-trust-switch")).toHaveAttribute("aria-checked", "false");
  });

  // @covers FR-01.71
  test("Trust its approvals says Leadwright is working, then shows its warning", async ({ page }) => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const warning = "only 3 approval(s) by 'planner' of 'writer' were confirmed unchanged (fewer than 10); trust is on anyway";
    await page.route("**/api/org/leads/writer/trust", async (route) => {
      expect(route.request().postDataJSON()).toEqual({ approver: "planner", trusted: true });
      await held;
      await route.fulfill({ json: { id: "writer", approver: "planner", trusted: true, changed: true, confirmedUnchanged: 3, warning } });
    });
    await page.goto("/org/assistants/writer");
    const sw = page.getByTestId("assistant-trust-switch");
    await sw.click();
    await expect(sw).toContainText("Switching on");
    await expect(sw).toHaveAttribute("aria-busy", "true");
    release();
    await expect(page.getByTestId("assistant-trust-warning")).toHaveText(warning);
  });
});
