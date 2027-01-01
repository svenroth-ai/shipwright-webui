/*
 * Assistant page Edit dialogs — real-browser smoke (FR-01.71, assistant-
 * sessions WU 9B, AS-14). Runs through the isolated stack (npm run
 * test:e2e), which points HOME at a fresh temp dir; `~/.claude/leads/
 * leadwright.json` is this file's own fixture, seeded/removed per test —
 * never the operator's real leads.
 *
 * The isolated stack configures no Leadwright checkout. The 412 below is the
 * real server's: another writer (this test, on disk) changes the record
 * while the dialog is open, and the server refuses the stale rev before any
 * CLI would run, with the record as it is now. Writes that would reach
 * Leadwright answer 503 leadwright_not_configured here, which the dialog
 * must show as an error that keeps the dialog open; the CLI round trips are
 * covered by the route tests and the iterate's real-CLI probes.
 */
import { test, expect } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const LEADS_ROOT = guardedLeadsRoot();
const STATE = path.join(LEADS_ROOT, LEADWRIGHT_STATE_FILE);

function writeState() {
  mkdirSync(LEADS_ROOT, { recursive: true });
  writeFileSync(
    STATE,
    leadwrightStateJson({
      planner: { name: "Content planner", stage: "proposes", schedule: "0 8 * * 1-5" },
      writer: { name: "Content writer", reports_to: "planner", stage: "acts" },
    }),
    "utf8",
  );
}

/** Another writer: what Leadwright would do, a new rev and a new wake. */
function otherWriterChangesPlanner() {
  const doc = JSON.parse(readFileSync(STATE, "utf8"));
  doc.assistants.planner.rev = 2;
  doc.assistants.planner.wake = { schedule: "0 9 * * *" };
  doc.assistants.planner.output = { name: "weekly plan" };
  writeFileSync(STATE, JSON.stringify(doc, null, 2), "utf8");
}

test.describe("Assistant page Edit dialogs (assistant-sessions WU 9B)", () => {
  test.beforeEach(() => {
    removeLeadsPath(LEADS_ROOT);
    writeState();
  });
  test.afterEach(() => removeLeadsPath(LEADS_ROOT));

  // @covers FR-01.71
  test("a budget change another writer beat shows 412 and the assistant as it is now; Start again loads the new state", async ({ page }) => {
    await page.route("**/api/org/assistants/model-catalogue", route => route.fulfill({json:{models:["claude-sonnet-5-5"],pricedModels:["claude-sonnet-5-5"]}}));
    await page.goto("/org/assistants/planner?tab=settings&setting=budget");
    await expect(page.getByTestId("assistant-title")).toHaveText("Content planner");
    await page.getByTestId("assistant-edit-budget").click();
    const dialog = page.getByTestId("assistant-edit-dialog-budget");
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("assistant-wizard-budget").fill("25");
    await dialog.getByRole("button",{name:"Assistant model",exact:true}).click();
    await page.getByRole("menuitemradio",{name:"Sonnet 5.5",exact:true}).click();
    await dialog.getByRole("button",{name:"Learning model",exact:true}).click();
    await page.getByRole("menuitemradio",{name:/Same as assistant/}).click();
    otherWriterChangesPlanner();
    await dialog.getByTestId("assistant-edit-save").click();
    const conflict = dialog.getByTestId("assistant-edit-conflict");
    await expect(conflict).toContainText("412");
    await expect(conflict).toContainText("Nothing you entered was saved");
    await expect(conflict.getByTestId("assistant-edit-conflict-state")).toContainText("On a schedule (0 9 * * *)");
    await expect(conflict.getByTestId("assistant-edit-conflict-state")).toContainText("weekly plan");
    await expect(dialog.getByTestId("assistant-edit-save")).toBeDisabled();
    expect(JSON.parse(readFileSync(STATE, "utf8")).assistants.planner.budget).toEqual({ window: "rolling-7d" });
    await dialog.getByTestId("assistant-edit-restart").click();
    await expect(conflict).toHaveCount(0);
    await expect(dialog.getByTestId("assistant-edit-save")).toBeEnabled();
    // Against the current rev the server goes on to Leadwright, which this stack has not configured: an error, the dialog stays.
    await dialog.getByTestId("assistant-edit-save").click();
    await expect(dialog.getByTestId("assistant-edit-error")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("assistant-edit-budget")).toBeFocused();
  });

  // @covers FR-01.71
  test("every setting has a keyboard-reachable Edit; raising the stage and archiving ask once before anything is sent", async ({ page }) => {
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().includes("/settings/")) writes.push(r.url());
    });
    await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    const settings = page.getByTestId("assistant-settings");
    await expect(settings.getByRole("button", { name: /^Edit / })).toHaveCount(7);
    await expect(page.getByTestId("assistant-skill-edit")).toBeEnabled();
    await page.locator("summary").filter({hasText:"Autonomy"}).click();
    await page.getByTestId("assistant-stage-acts").click();
    await expect(page.getByTestId("assistant-stage-confirm")).toContainText("act on its own");
    await page.getByTestId("assistant-stage-confirm-no").click();
    await page.locator("summary").filter({hasText:"Pause or archive"}).click();
    await page.getByTestId("assistant-status-archive").click();
    await expect(page.getByTestId("assistant-status-archive-confirm")).toContainText("Restore is on the Org page");
    await page.getByTestId("assistant-status-archive-no").click();
    expect(writes).toEqual([]);
  });

  test("assistant and learning models use distinct choices and one budget on mobile and desktop", async ({page}, info) => {
    const ids = ["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"];
    let globalLearning = ids[1];
    await page.route("**/api/org/assistants/model-catalogue", route => route.fulfill({json:{models:ids,pricedModels:ids}}));
    await page.route("**/api/org/assistants/model-options?*", route => route.fulfill({json:{legacy:false,assistantModel:ids[0],learningModel:globalLearning,assessmentModel:globalLearning}}));
    await page.route("**/api/settings", async route => {
      if (route.request().method() === "PUT") {
        const change=route.request().postDataJSON();
        if (change.defaultLearningModel !== undefined) globalLearning=change.defaultLearningModel;
      }
      return route.fulfill({json:{data:{defaultModel:ids[0],defaultLearningModel:globalLearning,taskView:"chat"}}});
    });
    await page.setViewportSize({width:1440,height:900});
    await page.goto("/settings/leadwright");
    const defaultLearning = page.getByLabel("Default learning model");
    await expect(defaultLearning).toContainText("Haiku 5.5");
    await defaultLearning.press("Enter");
    await expect(page.getByRole("menuitemradio",{name:"Opus 5.6"})).toBeVisible();
    await page.screenshot({path:info.outputPath("global-menu-1440.png"),animations:"disabled"});
    await page.getByRole("menuitemradio",{name:"Opus 5.6"}).press("Enter");
    await expect(defaultLearning).toContainText("Opus 5.6");
    await page.screenshot({path:info.outputPath("global-learning-1440.png"),animations:"disabled"});
    await page.setViewportSize({width:390,height:844});
    await expect(defaultLearning).toBeVisible();
    await page.screenshot({path:info.outputPath("global-learning-390.png"),animations:"disabled"});
    await page.goto("/org/assistants/planner?tab=settings&setting=budget");
    const dialog=page.getByTestId("assistant-edit-dialog-budget");
    for (const width of [1440,820,390]) {
      await page.setViewportSize({width,height:900});
      await page.getByTestId("assistant-edit-budget").click();
      await expect(dialog.getByLabel("Assistant model")).toBeEnabled();
      const bounds=await dialog.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(width === 390 ? 390 : 640);
      await dialog.getByLabel("Assistant model").click();
      await expect(page.getByRole("menuitemradio",{name:"Sonnet 5.6",exact:true})).toBeVisible();
      await page.screenshot({path:info.outputPath(`assistant-menu-${width}.png`),animations:"disabled"});
      await page.getByRole("menuitemradio",{name:"Sonnet 5.6",exact:true}).click();
      await dialog.getByLabel("Learning model").click();
      await page.getByRole("menuitemradio",{name:"Haiku 5.5",exact:true}).click();
      await dialog.getByTestId("assistant-wizard-budget").fill("40");
      await expect(dialog.getByLabel("Assistant model")).toContainText("Sonnet 5.6");
      await expect(dialog.getByLabel("Learning model")).toContainText("Haiku 5.5");
      await expect(dialog.getByTestId("assistant-edit-save")).toBeInViewport();
      await page.screenshot({path:info.outputPath(`assistant-models-${width}.png`),animations:"disabled"});
      if (width !== 390) await dialog.getByRole("button",{name:"Cancel"}).click();
    }
    let saved: unknown;
    await page.route("**/api/org/leads/planner/settings/budget", route => {
      saved=route.request().postDataJSON();
      return route.fulfill({json:{id:"planner",rev:2,changed:true}});
    });
    await dialog.getByTestId("assistant-edit-save").click();
    await expect.poll(()=>saved).toMatchObject({change:{usd:40,launchModel:ids[0],learningModel:ids[1]}});
    await expect(dialog).toHaveCount(0);
  });

  // @covers FR-01.71
  test("on a phone the wake dialog fits the screen and Save stays reachable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/org/assistants/planner");
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await page.getByTestId("assistant-edit-wakes").click();
    const dialog = page.getByTestId("assistant-edit-dialog-wake-output");
    await expect(dialog).toBeVisible();
    // iterate-2026-12-08-7-org: on a phone it is a sheet that slides up, so wait for it to settle.
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box !== null && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844;
      })
      .toBe(true);
    await expect(dialog.getByTestId("assistant-wizard-output")).toHaveValue("planner output");
    await expect(dialog.getByTestId("assistant-edit-save")).toBeInViewport();
  });
});
