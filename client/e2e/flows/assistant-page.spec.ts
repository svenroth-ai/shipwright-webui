/*
 * Assistant page — real-browser smoke (FR-01.71, assistant-sessions WU 14B).
 * Runs through the isolated stack (npm run test:e2e), which points HOME at a
 * fresh temp dir; `~/.claude/leads/leadwright.json` is this file's own
 * fixture, seeded/removed per test — never the operator's real leads.
 *
 * The isolated stack configures no Leadwright checkout, so the two CLI reads
 * (`skill show`, `skill control-status`) answer 503 leadwright_not_configured
 * here: the page must still render and show that as a neutral line, never as
 * the control hint and never as a blank page. The CLI round trips themselves
 * are covered by the route tests and the iterate's real-CLI probes.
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
      planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
      writer: { name: "Content writer", reports_to: "planner", stage: "acts" },
    }),
  );
  const outputs: Record<string, unknown> = {};
  for (let i = 1; i <= 12; i++) {
    const day = String(i).padStart(2, "0");
    outputs[`o${i}`] =
      i === 10
        ? { rev: 1, assistant: "planner", name: "content plan", ref: `plan-${i}.md`, at: `2026-11-${day}T08:00:00Z`, status: "rejected", reason: "too much video" }
        : { rev: 1, assistant: "planner", name: "content plan", ref: `plan-${i}.md`, at: `2026-11-${day}T08:00:00Z`, status: "approved", approvedBy: "you" };
  }
  doc.outputs = outputs;
  // FR-01.80: the planner's newest five proposals were approved (Inbox and session), the sixth newest was declined.
  const items: Record<string, unknown> = {};
  for (let i = 1; i <= 7; i++) {
    items[`i${i}`] = {
      rev: 2,
      kind: "task_proposal",
      assistant: "planner",
      at: `2026-11-${String(i).padStart(2, "0")}T09:00:00Z`,
      state: i === 2 ? "declined" : "done",
      decidedBy: i % 2 === 0 ? "you" : "operator-turn:t-" + i,
    };
  }
  doc.items = items;
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE), JSON.stringify(doc, null, 2), "utf8");
}

test.describe("Assistant page (assistant-sessions WU 14B)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.80
  test("a proposing assistant shows 5 proposals in a row approved next to its stage, and the stage stays proposes", async ({ page }) => {
    // Items 3..7 were approved (Inbox and session), item 2 declined, item 1 older: the count stops at the decline.
    await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await page.locator("summary").filter({hasText:"Autonomy"}).click();
    await expect(page.getByTestId("assistant-approved-run")).toHaveText("5 proposals in a row approved");
    await expect(page.getByTestId("assistant-stage-proposes")).toHaveAttribute("aria-checked", "true");
    await page.goto("/org/assistants/writer");
    await expect(page.getByTestId("assistant-approved-run")).toHaveCount(0);
  });

  // @covers FR-01.71
  test("opens from the lead card name and lists the five newest finished outputs, More shows all twelve", async ({ page }) => {
    await page.goto("/org");
    await page.getByRole("radio", { name: "List", exact: true }).click();
    await page.locator('[data-testid="lead-card"][data-lead-id="planner"]').getByTestId("lead-page-link").click();
    await expect(page).toHaveURL(/\/org\/assistants\/planner$/);
    await expect(page.getByTestId("assistant-title")).toHaveText("Content planner");
    await expect(page.getByText(/Reports to you/)).toBeVisible();

    await page.locator("summary").filter({hasText:"Activity history"}).click();
    await page.locator("summary").filter({hasText:"Earlier activity"}).click();
    const finished = page.getByTestId("assistant-finished");
    await expect(finished.getByTestId("assistant-finished-row")).toHaveCount(5);
    await expect(finished.getByText("last 5 of 12")).toBeVisible();
    await finished.getByTestId("assistant-finished-more").click();
    const dialog = page.getByTestId("assistant-finished-dialog");
    await expect(dialog.getByTestId("assistant-finished-row")).toHaveCount(12);
    await expect(dialog.getByText(/too much video/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.getByRole("radio",{name:"Settings",exact:true}).click();
    await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
    await expect(page.getByTestId("assistant-skill-link")).toHaveText("/planner");
    await expect(page.getByTestId("assistant-skill-overview-error")).toContainText("Leadwright is not configured");
    await expect(page.getByTestId("assistant-control-hint")).toHaveCount(0);
  });

  // @covers FR-01.71
  test("on a phone the columns stack and the back arrow returns to the Org page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/org/assistants/planner");
    await expect(page.getByTestId("assistant-title")).toHaveText("Content planner");
    const tasks = await page.getByTestId("assistant-current-tasks").boundingBox();
    const activity = await page.getByTestId("assistant-doing-now").boundingBox();
    expect(tasks && activity && Math.abs(tasks.x - activity.x) < 2).toBeTruthy();
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await expect(page.getByTestId("assistant-settings")).toBeVisible();
    await expect(page.getByTestId("assistant-finished")).not.toBeVisible();
    await page.getByTestId("assistant-back").click();
    await expect(page).toHaveURL(/\/org$/);
  });

  // @covers FR-01.71
  test("an assistant that is not on the org chart says so", async ({ page }) => {
    await page.goto("/org/assistants/nobody");
    await expect(page.getByTestId("assistant-page-unknown")).toBeVisible();
  });
});
