import { test, expect } from "@playwright/test";
import { closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import path from "node:path";

import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject } from "../helpers/fixtures";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { DESKTOP, PHONE, TABLET, TABLET_WIDE, open as openTriage, openDetails } from "../helpers/triage-devices-page";

import { capture, expectControlContrast, verifySegmentKeyboard, verifySwitchKeyboard, tabTo, expectTealFocus, verifySelectKeyboard, verifyPersistedSettingsSelect, verifyWrappedSelect, provideBundledProfiles, verifyForcedColorSelect, verifyForcedColorFocus, openAssistantWakeEdit, verifyAssistantWakeSelects, verifyInitialAssistantApprover } from "../helpers/desktop-control-proof";

const leadsRoot = guardedLeadsRoot();

for (const viewport of [PHONE, TABLET, TABLET_WIDE, DESKTOP]) {
  test.describe(`${viewport.width} control comparison`, { tag: "@FR-01.38" }, () => {
    const touch = viewport !== DESKTOP;
    test.use({ viewport, hasTouch: touch, isMobile: touch, actionTimeout: 8_000 });
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
    });

    test("board and new task", async ({ page, request }) => {
      const project = await seedProject(request, { name: "Quartz collection", adopted: true });
      const task = await seedTask(request, { title: "Index the annual records and validate the summary", projectId: project.projectId, cwd: project.path });
      try {
        await setActiveProject(page, project.projectId);
        await page.goto("/");
        if (viewport === PHONE) await page.getByTestId("phone-board-filter").click();
        await capture(page, "board", page.getByTestId("view-toggle-root").or(page.getByRole("radiogroup", { name: "View", exact: true })));
        const view = page.getByTestId("view-toggle-root").or(page.getByRole("radiogroup", { name: "View", exact: true }));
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

    test("settings switches, selects and runtime", async ({ page }) => {
      for (const [group, selector] of [
        ["reminder-mail", "input[type=checkbox], select"], ["task-states", "select"],
        ["terminal", "input[type=checkbox], select"], ["standalone-view", "input[type=checkbox]"],
        ["codex", "[role=radiogroup], select"], ["stack-profiles", "select"],
      ]) {
        await page.goto(`/settings/${group}`);
        const targets = page.locator(`.settings-card, .settings-section`).locator(selector);
        await expect(targets.first()).toBeVisible();
        if (viewport !== PHONE) await targets.first().scrollIntoViewIfNeeded();
        await capture(page, `settings-${group}`, targets);
        if (group === "reminder-mail") {
          await verifySwitchKeyboard(page, page.getByTestId("reminder-mail-enabled"), /^Send reminder mail$/, false);
          await verifySwitchKeyboard(page, page.getByTestId("reminder-mail-summary-empty"), /^Send the summary even when nothing is due$/, false);
          const format = page.locator("#reminder-mail-format");
          await expect(format).toHaveValue("both");
          await expect(format.locator("option")).toHaveCount(3);
          await verifySelectKeyboard(page, page.locator("#reminder-mail-summary-time"));
          await verifySelectKeyboard(page, page.locator("#reminder-mail-interval"));
          await verifySelectKeyboard(page, format);
        }
        if (group === "codex") {
          const runtime = page.getByRole("radiogroup", { name: "Runtime" });
          const claude = runtime.getByRole("radio", { name: "Claude" });
          const codex = runtime.getByRole("radio", { name: "Codex" });
          const saved = () => page.waitForResponse((response) =>
            response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/settings"
          );
          await expect(claude).toBeChecked();
          await tabTo(page, claude);
          await page.keyboard.press("ArrowRight");
          await expectTealFocus(codex);
          await expect(claude).toBeChecked();
          const keyboardSave = saved();
          await page.keyboard.press("Enter");
          expect((await keyboardSave).ok()).toBe(true);
          await page.reload();
          await expect(codex).toBeChecked();
          const pointerSave = saved();
          await claude.click();
          expect((await pointerSave).ok()).toBe(true);
          await page.reload();
          await expect(claude).toBeChecked();
          await verifyPersistedSettingsSelect(page, page.getByTestId("settings-codex-integration-mode-select"));
          await verifyPersistedSettingsSelect(page, page.getByTestId("settings-codex-availability-select"));
        }
        if (group === "terminal") {
          await verifySwitchKeyboard(page, page.getByTestId("settings-terminal-gpu-checkbox"), /^Use GPU acceleration(?: Off by default\..+)?$/, false);
          await verifySelectKeyboard(page, page.getByTestId("settings-terminal-appearance-select"));
        }
        if (group === "task-states") for (const select of await page.getByTestId(/^task-state-color-/).all()) await verifySelectKeyboard(page, select);
        if (group === "standalone-view") await verifySwitchKeyboard(page, page.getByTestId("standalone-view-toggle"), /^Hide Triage and Ship's Log$/, false);
      }
    });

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

    test("triage fix now, edit and promotion", async ({ page, request }) => {
      const projects = await seedTriageDevices(request);
      try {
        await openTriage(page);
        await page.getByTestId(`triage-item-${HIGH}-title`).press("Enter");
        const details = page.getByTestId("triage-detail-modal");
        await details.getByTestId("triage-fix-now").press("Enter");
        const fix = page.getByTestId("new-issue-modal-new-iterate");
        await capture(page, "fix-now", fix.locator("[role=radiogroup]"));
        if (touch) {
          const autonomy = fix.getByRole("radiogroup", { name: "Autonomy" });
          for (const name of ["Guided", "Autonomous"]) {
            const size = await autonomy.getByRole("radio", { name, exact: true }).boundingBox();
            expect(size?.height, `${name} hit height`).toBeGreaterThanOrEqual(44);
            expect(size?.width, `${name} hit width`).toBeGreaterThanOrEqual(44);
          }
        }
        const tiers = fix.getByTestId("model-tier-override-fields");
        await tiers.scrollIntoViewIfNeeded();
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
        await expect(page.getByTestId("org-lead-list")).toBeVisible();
        await capture(page, "org", page.locator('[data-testid="org-activity-button"], [data-testid="org-inventory-link"], [data-testid="org-new-lead-button"]'));
        if (viewport === DESKTOP) {
          await tabTo(page, page.getByTestId("org-activity-button"));
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("org-audit-timeline-modal")).toBeVisible();
          await page.keyboard.press("Escape");
          await tabTo(page, page.getByTestId("org-inventory-link"));
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(/\/org\/inventory$/);
          await page.goto("/org");
          await tabTo(page, page.getByTestId("org-new-lead-button"));
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(/\/org\/new-lead$/);
        }
        await page.goto("/org/assistants/reviewer");
        await page.getByRole("button", { name: "Edit approved by", exact: true }).click();
        const approval = page.getByTestId("assistant-edit-dialog-approver");
        const approver = approval.getByRole("combobox", { name: "Approved by" });
        await verifyInitialAssistantApprover(page, approver, touch);
        await expect(approver).toHaveValue("superior");
        await verifyWrappedSelect(page, approver, `${superior}, the assistant above it`);
        await tabTo(page, approval.getByRole("button", { name: "Cancel", exact: true }));
        await page.keyboard.press("Enter");
        await expect(approval).toHaveCount(0);
        await page.getByRole("button", { name: "Edit approved by", exact: true }).click();
        await verifySelectKeyboard(page, approver);
        await page.route("**/api/org/leads/reviewer/settings/approver", (route) => route.fulfill({ json: {} }));
        const save = page.waitForRequest((req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith("/reviewer/settings/approver"));
        await tabTo(page, approval.getByRole("button", { name: "Save", exact: true }));
        await page.keyboard.press("Enter");
        expect((await save).postDataJSON()).toMatchObject({ change: { approver: "recorder" } });
        const dialog = await openAssistantWakeEdit(page);
        await expect(dialog.getByTestId("assistant-wizard-output")).toHaveValue("recorder output");
        await capture(page, "assistant-edit", dialog.locator("select").or(dialog.getByRole("button", { name: /^(Cancel|Save)$/ })));
        await verifyAssistantWakeSelects(page, dialog, touch);
        await page.route("**/api/org/leads/recorder/skill", (route) => route.fulfill({ json: { skill: "recorder", text: "# Recorder\n\nCheck the record.\n", hash: "a".repeat(64) } }));
        await page.goto("/org/assistants/recorder");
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
  test("the default Runtime is independent of pointer mode at the same width", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/settings/codex");
    await expect(page.locator("html")).toHaveAttribute("data-input", "touch");
    await capture(page, "wide-touch-default-runtime", page.getByTestId("runtime-toggle"));
  });
});
