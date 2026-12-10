import { test, expect, type Locator, type Page } from "@playwright/test";
import { closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import path from "node:path";

import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, setActiveProject } from "../helpers/fixtures";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";
import { HIGH, seedTriageDevices } from "../helpers/triage-devices-fixture";
import { DESKTOP, PHONE, TABLET, TABLET_WIDE, open as openTriage, openDetails } from "../helpers/triage-devices-page";

const leadsRoot = guardedLeadsRoot();
const shots = process.env.DESKTOP_CONTROLS_SHOTS;

async function capture(page: Page, name: string, target: Locator) {
  await expect(target.first()).toBeVisible();
  const rows = await target.evaluateAll((elements) => elements.filter((el) => el.checkVisibility()).map((el) => {
    const css = getComputedStyle(el);
    const active = el.querySelector('[aria-checked="true"], [aria-selected="true"]');
    const value = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text : undefined;
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const spare = value ? el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - ctx.measureText(value).width : null;
    return {
      id: el.getAttribute("data-testid") ?? el.id,
      tag: el.tagName, height: el.getBoundingClientRect().height, background: css.backgroundColor,
      selected: active ? getComputedStyle(active).backgroundColor : null,
      appearance: css.appearance, outline: `${css.outlineStyle} ${css.outlineColor}`, arrow: css.backgroundImage !== "none", spare,
    };
  }));
  expect(rows.length, `${name} controls`).toBeGreaterThan(0);
  for (const row of rows) {
    const control = `${name}: ${row.id}`;
    if (row.selected !== null) {
      expect(row.background, `${control} track`).toBe("rgb(231, 229, 228)");
      expect(row.selected, `${control} active segment`).toBe("rgb(255, 255, 255)");
    } else if (row.tag === "INPUT") {
      expect(row.appearance, `${control} switch`).toBe("none");
      expect(row.height, `${control} switch track`).toBe(31);
    } else if (row.tag === "SELECT") {
      expect(row.appearance, `${control} select`).toBe("none");
      expect(row.arrow, `${control} chevron`).toBe(true);
      if (row.spare !== null) expect(row.spare, `${control} selected text fits`).toBeGreaterThanOrEqual(0);
    }
    if (name === "edit-task-close") expect(row.outline).toBe("solid rgb(14, 122, 107)");
  }
  const buttons = rows.filter((row) => row.tag === "BUTTON" || row.tag === "A");
  if (["org", "assistant-edit", "markdown-edit"].includes(name)) {
    expect(buttons).toHaveLength(name === "org" ? 3 : 2);
    for (const button of buttons) expect(button.height, `${name}: ${button.id} height`).toBeCloseTo(buttons[0]!.height, 2);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} horizontal overflow`).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: path.join(shots, `${page.viewportSize()!.width}-${name}.png`), animations: "disabled" });
}

async function verifySegmentKeyboard(group: Locator) {
  const selected = group.getByRole("radio", { checked: true });
  await expect(selected).toHaveCount(1);
  const label = await selected.innerText();
  await selected.press("ArrowRight");
  await expect(selected).toBeFocused();
  await expect(selected).not.toHaveText(label);
  await expect(selected).toHaveCSS("outline-style", "solid");
  await selected.press("ArrowLeft");
  await expect(selected).toHaveText(label);
  await expect(group).toBeVisible();
}

async function verifySwitchKeyboard(box: Locator, name: RegExp, checked: boolean) {
  await expect(box).toHaveAccessibleName(name);
  await expect(box).toBeChecked({ checked });
  await box.press("Space");
  await expect(box).toBeChecked({ checked: !checked });
  await expect(box).toHaveCSS("outline-style", "solid");
  await box.press("Space");
  await expect(box).toBeChecked({ checked });
}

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
        if (viewport !== PHONE) {
          await page.getByTestId("view-toggle-board").press("ArrowRight");
          await expect(page.getByTestId("task-list-table")).toBeVisible();
          await page.getByTestId("view-toggle-list").press("ArrowLeft");
          await expect(page.getByTestId("view-toggle-board")).toHaveAttribute("aria-checked", "true");
        }
        await page.goto("/");
        await expect(page.getByTestId("task-board-page")).toBeVisible();
        const primary = page.getByTestId("create-menu-primary");
        if (await primary.isVisible()) await primary.press("Enter");
        else {
          await page.getByTestId("create-menu-caret").or(page.getByTestId("create-menu-cascade-trigger")).click();
          await page.getByTestId("create-menu-item-new-task").press("Enter");
        }
        await capture(page, "new-task", page.getByTestId("runtime-toggle"));
        await verifySegmentKeyboard(page.getByTestId("runtime-toggle"));
      } finally {
        await cleanupTaskCwd(request, task);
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
          await verifySwitchKeyboard(page.getByTestId("reminder-mail-enabled"), /^Send reminder mail$/, false);
          await verifySwitchKeyboard(page.getByTestId("reminder-mail-summary-empty"), /^Send the summary even when nothing is due$/, false);
          const format = page.locator("#reminder-mail-format");
          await expect(format).toHaveValue("both");
          await expect(format.locator("option")).toHaveCount(3);
        }
        if (group === "codex" && viewport === DESKTOP) {
          const runtime = page.getByRole("radiogroup", { name: "Runtime" });
          const claude = runtime.getByRole("radio", { name: "Claude" });
          const codex = runtime.getByRole("radio", { name: "Codex" });
          const saved = () => page.waitForResponse((response) =>
            response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/settings"
          );
          await expect(claude).toBeChecked();
          await claude.press("ArrowRight");
          await expect(codex).toBeFocused();
          await expect(claude).toBeChecked();
          const keyboardSave = saved();
          await codex.press("Enter");
          expect((await keyboardSave).ok()).toBe(true);
          await page.reload();
          await expect(codex).toBeChecked();
          const pointerSave = saved();
          await claude.click();
          expect((await pointerSave).ok()).toBe(true);
          await page.reload();
          await expect(claude).toBeChecked();
        }
        if (group === "terminal") await verifySwitchKeyboard(page.getByTestId("settings-terminal-gpu-checkbox"), /^Use GPU acceleration(?: Off by default\..+)?$/, false);
        if (group === "standalone-view") await verifySwitchKeyboard(page.getByTestId("standalone-view-toggle"), /^Hide Triage and Ship's Log$/, false);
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
        await verifySwitchKeyboard(page.getByTestId("folder-tree-show-ignored-toggle"), /Show ignored entries/, true);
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
        await verifySegmentKeyboard(edit.getByTestId("runtime-toggle"));
        await edit.getByRole("button", { name: "Close", exact: true }).press("Enter");
        await expect(edit).toHaveCount(0);
        await page.goto("/projects");
        await page.getByTestId(`projects-settings-${project.projectId}`).click();
        const shared = page.getByTestId("project-settings-shared").getByRole("checkbox");
        await capture(page, "project-settings", shared);
        await verifySwitchKeyboard(shared, /Keep Web UI data in the repo/, false);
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
        const tiers = fix.getByTestId("model-tier-override-fields");
        await tiers.scrollIntoViewIfNeeded();
        await capture(page, "fix-now-selects", tiers.locator("select"));
        await expect(tiers.locator("select")).toHaveCount(2);
        await verifySegmentKeyboard(fix.getByRole("radiogroup", { name: "Autonomy" }));
        await verifySegmentKeyboard(fix.getByRole("radiogroup", { name: "Runtime" }));

        await openTriage(page);
        const row = page.getByTestId(`triage-item-${HIGH}`);
        if (touch) {
          await page.getByTestId(`triage-row-${HIGH}-more`).press("Enter");
          await page.getByRole("button", { name: "Promote", exact: true }).press("Enter");
        } else {
          await row.hover();
          await row.getByTestId(`triage-card-promote-${HIGH}`).click();
        }
        await capture(page, "triage-promote", page.getByTestId("triage-promote-modal").locator("select"));

        await openTriage(page);
        if (touch) {
          await page.getByTestId(`triage-row-${HIGH}-more`).press("Enter");
          await page.getByRole("button", { name: "Edit title and severity", exact: true }).press("Enter");
        } else await (await openDetails(page, HIGH)).getByTestId("triage-edit-toggle").click();
        const severity = touch
          ? page.getByTestId("triage-edit-dialog").getByRole("combobox", { name: "Severity" })
          : page.getByTestId("triage-amend-severity");
        await capture(page, "triage-edit", severity);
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
      try {
        try {
          writeFileSync(fixtureFd, leadwrightStateJson({
            recorder: { name: "Research recorder", stage: "proposes", schedule: "0 8 * * 1-5" },
            reviewer: { name: "Archive reviewer for extended quarterly reports", stage: "acts", reports_to: "recorder" },
            indexer: { name: "Record indexer", stage: "watches", status: "inactive" },
          }));
        } finally {
          closeSync(fixtureFd);
        }
        await page.goto("/org");
        await expect(page.getByTestId("org-lead-list")).toBeVisible();
        await capture(page, "org", page.locator('[data-testid="org-activity-button"], [data-testid="org-inventory-link"], [data-testid="org-new-lead-button"]'));
        await page.goto("/org/assistants/recorder");
        await page.getByRole("button", { name: "Edit wakes", exact: true }).click();
        const dialog = page.getByTestId("assistant-edit-dialog-wake-output");
        await expect(dialog.getByTestId("assistant-wizard-output")).toHaveValue("recorder output");
        await capture(page, "assistant-edit", dialog.locator("select").or(dialog.getByRole("button", { name: /^(Cancel|Save)$/ })));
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
