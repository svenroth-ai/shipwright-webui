import { test, expect } from "@playwright/test";
import { closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import path from "node:path";

import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject } from "../helpers/fixtures";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { DESKTOP, PHONE, TABLET, TABLET_WIDE, open as openTriage, openDetails } from "../helpers/triage-devices-page";
import { expectControlContrast } from "../helpers/desktop-control-contrast";
import { captureEach, captureVisible, expectOutlinedSelect, provideProjectModelDefaults } from "../helpers/desktop-control-screenshots";
import { verifySettingsControls } from "../helpers/desktop-control-settings";
import { capture, verifySegmentKeyboard, verifySwitchKeyboard, tabTo, expectTealFocus, verifySelectKeyboard, verifyWrappedSelect, provideBundledProfiles, verifyForcedColorSelect, verifyForcedColorFocus, openAssistantWakeEdit, verifyAssistantWakeSelects, verifyInitialAssistantApprover, verifyMenuKeyboard } from "../helpers/desktop-control-proof";
import { touchOf, expectReach } from "../helpers/touch-area";

const leadsRoot = guardedLeadsRoot();

for (const viewport of [PHONE, TABLET, TABLET_WIDE, DESKTOP]) {
  test.describe(`${viewport.width} control comparison`, { tag: "@FR-01.38" }, () => {
    const touch = viewport !== DESKTOP;
    test.use({ viewport, hasTouch: touch, isMobile: touch, actionTimeout: 8_000 });
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
    });

    // @covers FR-01.38
    test("board and new task", async ({ page, request }) => {
      const project = await seedProject(request, { name: "Quartz collection", adopted: true });
      const task = await seedTask(request, { title: "Index the annual records and validate the summary", projectId: project.projectId, cwd: project.path });
      try {
        await setActiveProject(page, project.projectId);
        await page.goto("/");
        // phone and the narrow touch tablet (820) keep the view switch in the "View and filters" sheet
        if (viewport === PHONE) await page.getByTestId("phone-board-filter").click();
        else if (viewport === TABLET) await page.getByRole("button", { name: "View and filters", exact: true }).click();
        const view = page.getByRole("radiogroup", { name: viewport === PHONE || viewport === TABLET ? "View" : "Task view", exact: true });
        await capture(page, "board", view);
        await tabTo(page, view.getByRole("radio", { name: "Board", exact: true }));
        await page.keyboard.press("ArrowRight");
        const list = view.getByRole("radio", { name: "List", exact: true, checked: true });
        await expectTealFocus(list);
        await expectControlContrast(list, "segment");
        if (viewport !== PHONE) await expect(page.getByTestId("task-list-table")).toBeVisible();
        await page.keyboard.press("ArrowLeft");
        await verifyForcedColorFocus(view.getByRole("radio", { name: "Board", exact: true, checked: true }));
        await page.goto("/");
        await expect(page.getByTestId("task-board-page")).toBeVisible();
        const primary = page.getByTestId("create-menu-primary");
        if (await primary.isVisible()) await primary.press("Enter");
        else {
          await page.getByTestId("create-menu-caret").or(page.getByTestId("create-menu-cascade-trigger")).click();
          await page.getByTestId("create-menu-item-new-task").press("Enter");
        }
        await capture(page, "new-task", page.getByTestId("runtime-toggle"));
        await verifySegmentKeyboard(page, page.getByTestId("runtime-toggle"));
      } finally {
        await cleanupTaskCwd(request, task);
        await cleanupProject(request, project);
      }
    });

    // @covers FR-01.38
    test("Stack profiles shows the full selected project name", async ({ page, request }) => {
      const name = "Quarterly archive inventory and year-end records reconciliation for regional collections and branches";
      const project = await seedProject(request, { name });
      try {
        await provideBundledProfiles(page);
        await page.goto("/settings/stack-profiles");
        const select = page.getByTestId("stack-profiles-project");
        await select.selectOption(project.projectId);
        await expect(select.locator("option:checked")).toHaveText(name);
        await verifyWrappedSelect(page, select, name, "stack-profiles-long-project");
        await expect(select).toHaveAccessibleName("Also show profiles of project");
        await verifyForcedColorSelect(page, select, name);
        await verifySelectKeyboard(page, page.getByTestId("stack-profiles-scope"));
        await verifySelectKeyboard(page, select);
        await expect(select).toHaveValue("");
        await verifySelectKeyboard(page, page.getByTestId("stack-profiles-from"));
      } finally {
        await cleanupProject(request, project);
      }
    });

    // @covers FR-01.38
    test("settings switches, selects and runtime", async ({ page }) => {
      await verifySettingsControls(page);
    });

    // @covers FR-01.38
    test("task files, edit task and project settings", async ({ page, request }) => {
      const project = await seedProject(request, { name: "Beryl index", adopted: true });
      const task = await seedTask(request, { title: "Archive duplicate rows", projectId: project.projectId, cwd: project.path, files: { "notes.md": "# Notes\n" } });
      try {
        await setActiveProject(page, project.projectId);
        await page.goto(`/tasks/${task.taskId}`);
        await expect(page.getByTestId("task-detail-page")).toBeVisible();
        if (viewport === PHONE || viewport === TABLET) await page.getByTestId("pane-tab-left").click();
        await capture(page, "task-files", page.getByTestId("folder-tree-show-ignored-toggle"));
        // The adjacent terminal can consume Tab as terminal input. Start in Files.
        await page.getByTestId("folder-tree-refresh").click();
        await verifySwitchKeyboard(page, page.getByTestId("folder-tree-show-ignored-toggle"), /Show ignored entries/, true);
        await page.goto(`/tasks/${task.taskId}`);
        await page.getByTestId("task-detail-menu-trigger").click();
        await page.getByTestId("task-detail-menu-edit-task").click();
        const edit = page.getByTestId("edit-task-modal");
        await expect(edit.getByTestId("edit-task-title-input")).toBeVisible();
        if (viewport !== PHONE) {
          const close = edit.getByTestId("edit-task-modal-close");
          await edit.getByTestId("edit-task-title-input").press("Shift+Tab");
          await expect(close).toBeFocused();
          await expect(close).toHaveCSS("outline-color", "rgb(14, 122, 107)");
          await capture(page, "edit-task-close", close);
        }
        await capture(page, "edit-task", edit.locator("[role=radiogroup], select"));
        await captureVisible(edit.getByTestId("edit-task-task-state-select"), "edit-task-state");
        for (const select of await edit.locator("select:enabled").all()) await verifySelectKeyboard(page, select);
        await verifySegmentKeyboard(page, edit.getByTestId("runtime-toggle"));
        await edit.getByRole("button", { name: "Close", exact: true }).press("Enter");
        await expect(edit).toHaveCount(0);
        await page.goto("/projects");
        await page.getByTestId(`projects-settings-${project.projectId}`).click();
        const shared = page.getByTestId("project-settings-shared").getByRole("checkbox");
        await capture(page, "project-settings", shared);
        await verifySwitchKeyboard(page, shared, /Keep Web UI data in the repo/, false);
      } finally {
        await cleanupTaskCwd(request, task);
        await cleanupProject(request, project);
      }
    });

    // @covers FR-01.38
    test("triage fix now, edit and promotion", async ({ page, request }) => {
      const projects = await seedTriageDevices(request);
      try {
        await openTriage(page);
        await page.getByTestId(`triage-item-${HIGH}-title`).press("Enter");
        const details = page.getByTestId("triage-detail-modal");
        await provideProjectModelDefaults(page);
        await details.getByTestId("triage-fix-now").press("Enter");
        const fix = page.getByTestId("new-issue-modal-new-iterate");
        await capture(page, "fix-now", fix.locator("[role=radiogroup]"));
        if (touch) {
          const autonomy = fix.getByRole("radiogroup", { name: "Autonomy" });
          for (const name of ["Guided", "Autonomous"]) {
            const size = await touchOf(autonomy.getByRole("radio", { name, exact: true }));
            expect(size.areaH, `${name} hit height`).toBeGreaterThanOrEqual(44);
            expect(size.areaW, `${name} hit width`).toBeGreaterThanOrEqual(44);
          }
        }
        const tiers = fix.getByTestId("model-tier-override-fields");
        await tiers.scrollIntoViewIfNeeded();
        await expect(tiers.locator("select option:checked")).toHaveText(["Project default — Sonnet", "Project default — Opus"]);
        await captureEach(tiers.locator("select"), "fix-now-selects");
        await capture(page, "fix-now-selects", tiers.locator("select"));
        await expect(tiers.locator("select")).toHaveCount(2);
        for (const select of await tiers.locator("select").all()) await verifySelectKeyboard(page, select);
        await verifySegmentKeyboard(page, fix.getByRole("radiogroup", { name: "Autonomy" }));
        await verifySegmentKeyboard(page, fix.getByRole("radiogroup", { name: "Runtime" }));

        await openTriage(page);
        const row = page.getByTestId(`triage-item-${HIGH}`);
        if (touch) {
          await page.getByTestId(`triage-row-${HIGH}-more`).press("Enter");
          await page.getByRole("button", { name: "Promote", exact: true }).press("Enter");
        } else {
          await row.hover();
          await row.getByTestId(`triage-card-promote-${HIGH}`).click();
        }
        const promoteSelects = page.getByTestId("triage-promote-modal").locator("select");
        await capture(page, "triage-promote", promoteSelects);
        for (const select of await promoteSelects.all()) await verifySelectKeyboard(page, select);

        await openTriage(page);
        if (touch) {
          await page.getByTestId(`triage-row-${HIGH}-more`).press("Enter");
          await page.getByRole("button", { name: "Edit title and severity", exact: true }).press("Enter");
        } else await (await openDetails(page, HIGH)).getByTestId("triage-edit-toggle").click();
        const severity = touch
          ? page.getByTestId("triage-edit-dialog").getByRole("combobox", { name: "Severity" })
          : page.getByTestId("triage-amend-severity");
        await capture(page, "triage-edit", severity);
        await verifySelectKeyboard(page, severity);
      } finally {
        for (const project of projects) await cleanupProject(request, project);
      }
    });

    // @covers FR-01.38
    test("org header and assistant forms", async ({ page }) => {
      // The harness creates a fresh temporary home for the stack. Each test
      // owns only this exclusively created fixture, never the whole leads tree.
      mkdirSync(leadsRoot, { recursive: true });
      const fixtureFile = path.join(leadsRoot, LEADWRIGHT_STATE_FILE);
      const fixtureFd = openSync(fixtureFile, "wx");
      const superior = "Research and archival records coordinator for annual reporting";
      try {
        try {
          writeFileSync(fixtureFd, leadwrightStateJson({
            recorder: { name: superior, stage: "proposes", schedule: "0 8 * * 1-5" },
            reviewer: { name: "Archive reviewer for extended quarterly reports", stage: "acts", reports_to: "recorder" },
            indexer: { name: "Record indexer", stage: "watches", status: "inactive" },
          }));
        } finally {
          closeSync(fixtureFd);
        }
        await page.goto("/org");
        await page.getByRole("radio", {name:"List",exact:true}).click();
        await expect(page.getByTestId("org-lead-list")).toBeVisible();
        await page.getByRole("radio",{name:"Activity",exact:true}).click();
        await capture(page, "org-studio", page.locator('[data-testid="org-activity-button"], [data-testid="org-inventory-link"], [data-testid="org-new-lead-button"]'));
        if (touch) {
          for (const id of ["org-activity-button", "org-inventory-link", "org-new-lead-button"]) {
            const control = page.getByTestId(id);
            expect((await touchOf(control)).areaH, id).toBeGreaterThanOrEqual(44);
            await expectReach(control, id);
          }
        }
        if (viewport === DESKTOP) {
          await tabTo(page, page.getByTestId("org-activity-button"));
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("org-activity-button").locator("..")).toHaveAttribute("open", "");
          await page.keyboard.press("Enter");
          await tabTo(page, page.getByTestId("org-inventory-link"));
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(/\/org\/inventory$/);
          await page.goto("/org");
          await tabTo(page, page.getByTestId("org-new-lead-button"));
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(/\/org\/new-lead$/);
        }
        await page.goto("/org/assistants/reviewer");
        await page.getByRole("radio", { name: "Settings", exact: true }).click();
        await page.getByTestId("settings-nav-role").or(page.getByTestId("nav-row-role")).click();
        await page.getByRole("button", { name: "Edit approved by", exact: true }).click();
        const approval = page.getByTestId("assistant-edit-dialog-approver");
        const approver = approval.getByRole("button", { name: "Approved by" });
        await verifyInitialAssistantApprover(page, approver, touch);
        await expect(approver).toHaveAttribute("data-value", "superior");
        await expect(approver).toContainText(`${superior}, the assistant above it`);
        await tabTo(page, approval.getByRole("button", { name: "Cancel", exact: true }));
        await page.keyboard.press("Enter");
        await expect(approval).toHaveCount(0);
        await page.getByRole("button", { name: "Edit approved by", exact: true }).click();
        await verifyMenuKeyboard(page, approver, "superior");
        await page.route("**/api/org/leads/reviewer/settings/approver", (route) => route.fulfill({ json: {} }));
        const save = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith("/reviewer/settings/approver"));
        await tabTo(page, approval.getByRole("button", { name: "Save", exact: true }));
        await page.keyboard.press("Enter");
        expect((await save).postDataJSON()).toMatchObject({ change: { approver: "recorder" } });
        const dialog = await openAssistantWakeEdit(page);
        await expect(dialog.getByTestId("assistant-wizard-output")).toHaveValue("recorder output");
        for (const select of await dialog.locator("button[aria-haspopup=menu]").all()) await expectOutlinedSelect(select);
        await capture(page, "assistant-edit", dialog.locator("button[aria-haspopup=menu]").or(dialog.getByRole("button", { name: /^(Cancel|Save)$/ })));
        await verifyAssistantWakeSelects(page, dialog, touch);
        await page.route("**/api/org/leads/recorder/skill", (route) => route.fulfill({ json: { skill: "recorder", text: "# Recorder\n\nCheck the record.\n", hash: "a".repeat(64) } }));
        await page.goto("/org/assistants/recorder");
        await page.getByRole("radio", { name: "Settings", exact: true }).click();
        await page.getByTestId("settings-nav-skill").or(page.getByTestId("nav-row-skill")).click();
        await page.getByTestId("assistant-skillmd-edit").click();
        await capture(page, "markdown-edit", page.getByTestId("md-editor-cancel").or(page.getByTestId("md-editor-review")));
      } finally {
        removeLeadsPath(fixtureFile);
      }
    });
  });
}

test.describe("wide touch uses the desktop palette", { tag: "@FR-01.38" }, () => {
  test.use({ viewport: DESKTOP, hasTouch: true, isMobile: true });
  // @covers FR-01.38
  test("the default Runtime is independent of pointer mode at the same width", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/settings/clients");
    await expect(page.locator("html")).toHaveAttribute("data-input", "touch");
    const runtime = page.getByTestId("settings-clients").getByRole("radiogroup", { name: "Runtime", exact: true });
    await captureVisible(runtime.getByRole("radio", { checked: true }), "wide-touch-default-runtime");
    await capture(page, "wide-touch-default-runtime", runtime);
  });
});
