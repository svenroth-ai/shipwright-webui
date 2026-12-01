/*
 * New-assistant wizard (assistant-sessions WU 9A, AS-13; replaces the legacy
 * seven-question lead wizard, W14). Real-browser smoke: the Org page's
 * "New assistant" CTA opens the wizard at step 1, the operator reaches the
 * skill check, and, since this E2E stack configures no Leadwright checkout,
 * the synchronous check says Leadwright is not configured instead of showing
 * a result; nothing can be finished. No Leadwright process runs here: the
 * CLI-backed paths are covered by the server route tests with a faked client.
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

// The isolated E2E stack points HOME at a fresh temp dir, so `~/.claude/leads`
// resolves per-worker rather than touching a real leads directory.
const LEADS_ROOT = guardedLeadsRoot();
const STATE_PATH = path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE);

test.describe("New-assistant wizard", () => {
  test.beforeEach(() => {
    mkdirSync(LEADS_ROOT, { recursive: true });
    writeFileSync(STATE_PATH, leadwrightStateJson({ "content-planner": { name: "Content planner", stage: "acts" } }), "utf8");
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.73
  test("the Org page's New assistant CTA opens the wizard at step 1", async ({ page }) => {
    await page.goto("/org");
    await page.getByTestId("org-new-lead-button").click();
    await expect(page).toHaveURL(/\/org\/new-lead$/);
    await expect(page.getByTestId("lead-setup-wizard")).toBeVisible();
    await expect(page.getByTestId("assistant-wizard-step-purpose")).toBeVisible();
  });

  // @covers FR-01.73
  test("reaches the skill check; with no Leadwright checkout configured it says so and offers no result", async ({ page }) => {
    await page.goto("/org/new-lead");
    await page.getByTestId("assistant-wizard-purpose").fill("Publish the approved content plan");
    await page.getByTestId("assistant-wizard-next").click();

    await expect(page.getByTestId("assistant-wizard-step-skill")).toBeVisible();
    // The existing assistant's skill is offered without typing anything.
    await expect(page.getByTestId("assistant-wizard-skill-opt")).toHaveCount(1);
    await expect(page.getByTestId("assistant-wizard-skill-opt")).toContainText("content-planner");
    await page.getByTestId("assistant-wizard-skill-opt").first().click();
    await page.getByTestId("assistant-wizard-next").click();

    await expect(page.getByTestId("assistant-wizard-step-check")).toBeVisible();
    await expect(page.getByTestId("assistant-wizard-check-error")).toContainText("Leadwright is not configured", { timeout: 15_000 });
    await expect(page.getByTestId("assistant-wizard-check-result")).toHaveCount(0);
    await expect(page.getByTestId("assistant-wizard-next")).toBeDisabled();
  });
});
