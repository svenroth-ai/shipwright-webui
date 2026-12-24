/*
 * New-assistant wizard (assistant-sessions WU 9A, AS-13; replaces the legacy
 * seven-question lead wizard, W14). Real-browser smoke: the Org page's
 * "New assistant" CTA opens the wizard at step 1, the operator reaches the
 * skill check, and, since this E2E stack configures no Leadwright checkout,
 * the synchronous check says Leadwright is not configured instead of showing
 * a result; nothing can be finished. No Leadwright process runs here: the
 * CLI-backed paths are covered by the server route tests with a faked client.
 */
import { test, expect, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { contrastRatio } from "../helpers/contrast";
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
    await page.getByTestId("assistant-wizard-existing").click();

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


async function verifySkillContrast(panel: Locator) {
  const ratios = await panel.evaluate((root) => Array.from(root.querySelectorAll("h1, .ol, .od, label, input:not([type=checkbox]), .aw-muted, .aw-int-i, .aw-int-i code, .aw-int-p, .aw-link, .aw-error, summary, button[data-testid='assistant-wizard-back'], button[data-testid='assistant-wizard-next']:not(:disabled)"))
    .filter((el) => el.getClientRects().length)
    .map((el) => {
      let surface = el;
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
      return [getComputedStyle(el).color, getComputedStyle(surface).backgroundColor, el.textContent?.trim() || el.getAttribute("id") || "Input"] as const;
    }));
  expect(ratios.length).toBeGreaterThan(3);
  for (const [fg, bg, label] of ratios) expect(contrastRatio(fg, bg), `${label} (${fg} on ${bg})`).toBeGreaterThanOrEqual(4.5);
}

for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]] as const) {
  test.describe(`Existing skill contrast at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1440 });
    test.beforeEach(() => {
      mkdirSync(LEADS_ROOT, { recursive: true });
      writeFileSync(STATE_PATH, leadwrightStateJson({ "content-planner": { name: "Content planner", stage: "acts" } }), "utf8");
    });
    test.afterEach(() => removeLeadsPath(LEADS_ROOT));

    // @covers FR-01.73
    test("keeps the skill picker, path, checks and optional improvement readable", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let fail = true;
      await page.route("**/api/org/assistants/skill-check?*", async (route) => {
        if (fail) return route.fulfill({ status: 503, json: { error: "leadwright_unavailable" } });
        return route.fulfill({ json: {
          skill: "content-planner", durationMs: 4, underControl: false, changedSinceControl: false,
          intent: { purpose: "Plan one brief per active project.", source: "derived", confirmed: false,
            capabilities: [{ id: "CAP-1", text: "Collect confirmed decisions." }], scenarios: [{ id: "SCN-1", text: "Put open decisions first." }],
            nonGoals: [{ id: "NG-1", text: "Never publish the brief." }] },
        } });
      });
      await page.goto("/org/new-lead");
      await page.getByTestId("assistant-wizard-existing").click();
      const pick = page.getByTestId("assistant-wizard-step-skill");
      await expect(pick.getByTestId("assistant-wizard-skill-opt")).toBeVisible();
      await page.screenshot({ path: info.outputPath(`existing-skill-${width}.png`), animations: "disabled" });
      await verifySkillContrast(pick);
      await pick.getByTestId("assistant-wizard-skill-folder-opt").click();
      await pick.getByTestId("assistant-wizard-skill-folder").fill("C:/Synthetic/Skills/content-planner");
      await verifySkillContrast(pick);
      await page.screenshot({ path: info.outputPath(`skill-folder-${width}.png`), animations: "disabled" });
      await pick.getByTestId("assistant-wizard-skill-opt").click();
      await expect(pick.getByRole("button", { name: "Create a new skill from these instructions" })).toBeVisible();
      await verifySkillContrast(pick);
      await pick.getByTestId("assistant-wizard-next").click();
      const check = page.getByTestId("assistant-wizard-step-check");
      await expect(check.getByRole("alert")).toBeVisible();
      await verifySkillContrast(check);
      fail = false;
      await check.getByRole("button", { name: "Check again" }).click();
      await expect(check.getByText("Plan one brief per active project.")).toBeVisible();
      await check.getByText("Capabilities, examples and limits").click();
      await expect(check.getByRole("button", { name: "Create a new skill from these instructions" })).toBeVisible();
      await verifySkillContrast(check);
      await page.screenshot({ path: info.outputPath(`skill-check-${width}.png`), animations: "disabled" });
      let submitted = 0;
      const snapshotDirectory = "C:/Synthetic/Skills/.env.leadwright-skill-backup-example/submission-example/files";
      await page.route("**/api/org/assistants/skill-check-task", async (route) => {
        expect(route.request().postDataJSON()).toEqual({ skill: "content-planner" });
        submitted++;
        return route.fulfill({ json: { assistant: "content-planner", skill: "content-planner", taskId: "task-fixture", snapshotDirectory } });
      });
      await check.getByText("Analyse the existing skill’s intent").click();
      expect(submitted).toBe(0);
      await check.getByRole("button", { name: "Create protected Board draft" }).click();
      const receipt = check.getByText(snapshotDirectory, { exact: true });
      await expect(receipt).toBeVisible();
      expect(submitted).toBe(1);
      await check.getByText(/On the host, copy these files/).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`skill-snapshot-${width}.png`), animations: "disabled" });
    });
  });
}
