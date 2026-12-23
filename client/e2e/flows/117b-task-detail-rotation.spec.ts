/*
 * Spec 117b — turning a tablet on Task Detail loses nothing (FR-01.38,
 * iterate-2026-12-08-3-task-detail): opened documents and unsaved editor text
 * survive upright <-> landscape, and a phone's Info -> Terminal -> Info keeps
 * its documents. Also: finger-sized controls in the touch column layout.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  cleanupProject,
  cleanupTaskCwd,
  seedProject,
  seedTask,
  setActiveProject,
  type SeededProject,
  type SeededTask,
} from "../helpers/fixtures";
import { measure } from "../helpers/touch-measure";
import { touchOf } from "../helpers/touch-area";

let project: SeededProject | undefined;
let task: SeededTask | undefined;

const UPRIGHT = { width: 820, height: 1180 };
const LANDSCAPE = { width: 1180, height: 820 };
const LARGE_UPRIGHT = { width: 1024, height: 1366 };

test.beforeEach(async ({ page, request }) => {
  project = await seedProject(request, { name: "117b rotation", adopted: true });
  task = await seedTask(request, {
    title: "117b rotation",
    projectId: project.projectId,
    cwd: project.path,
    files: { "notes.md": "# Notes\n\nFirst line.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n" },
  });
  await setActiveProject(page, project.projectId);
});
test.afterEach(async ({ request }) => {
  await cleanupTaskCwd(request, task);
  await cleanupProject(request, project);
  task = undefined;
  project = undefined;
});

async function openTask(page: Page): Promise<void> {
  await page.goto(`/tasks/${task!.taskId}`);
  await expect(page.getByTestId("task-detail-page")).toBeVisible({ timeout: 30_000 });
}

async function turnThrough(page: Page, check: () => Promise<void>): Promise<void> {
  for (const size of [LANDSCAPE, UPRIGHT, LARGE_UPRIGHT, LANDSCAPE, UPRIGHT]) {
    await page.setViewportSize(size);
    await expect(page.getByTestId("phone-task-tabs")).toHaveCount(size === LANDSCAPE ? 0 : 1);
    await check();
  }
}

/** Type in the rich editor and in the raw (table source) editor, then turn. */
async function typeAndTurn(page: Page, upright: () => Promise<void> = async () => {}): Promise<void> {
  await page.getByTestId("smart-viewer-edit").filter({ visible: true }).tap();
  const surface = page.getByTestId("md-editor-surface");
  await expect(surface).toContainText("First line.");
  await surface.getByText("First line.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed, not saved.");
  await surface.getByRole("cell", { name: "1" }).click();
  await page.getByTestId("md-tt-source").click();
  const raw = page.getByTestId("md-table-source-input");
  await raw.fill("| a | b |\n| - | - |\n| 9 | 8 |");
  await turnThrough(page, async () => {
    if ((await page.getByTestId("phone-task-tabs").count()) > 0) await upright();
    await expect(surface).toContainText("Typed, not saved.");
    await expect(raw).toHaveValue("| a | b |\n| - | - |\n| 9 | 8 |");
  });
}

test.describe("turning a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, viewport: LANDSCAPE });

  test("a file opened in columns keeps its tab and the unsaved text, also with the terminal in front", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("folder-tree-row-notes.md").tap();
    await expect(page.getByTestId("viewer-tab-notes.md")).toBeVisible();
    // `t` brings the terminal in front (focus mode); leaving that mode keeps it the front pane.
    // the terminal may take focus once it connects (accepted behaviour); `t` only enters focus mode from outside it,
    // so wait for the connection, then put focus back on the tree row
    await expect(page.getByTestId("embedded-terminal")).toHaveAttribute("data-ws-ready", "true", { timeout: 20_000 });
    await page.getByTestId("folder-tree-row-notes.md").focus();
    await page.keyboard.press("t");
    const maximize = page.getByTestId("terminal-maximize");
    await expect(maximize).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".xterm-helper-textarea").first()).toBeFocused();
    await maximize.tap();
    await expect(maximize).toHaveAttribute("aria-pressed", "false");
    await typeAndTurn(page, async () => {
      await expect(page.getByTestId("pane-tab-terminal")).toHaveAttribute("aria-checked", "true");
    });
    await page.getByTestId("md-editor-cancel").tap();
    await page.getByTestId("md-editor-discard-confirm").tap(); // typed text: touch asks first
    await page.getByTestId("pane-tab-left").tap();
    await page.getByTestId("folder-tree-row-notes.md").tap();
    await expect(page.getByTestId("viewer-tab-notes.md").filter({ visible: true })).toBeVisible();
  });

  test("a document opened in Mission survives both layouts, and Info -> Terminal -> Info", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("mission-tab-mission").tap();
    await page.getByTestId("mission-side-seg-folders").tap();
    await page.getByTestId("mission-side").getByTestId("folder-tree-row-notes.md").tap();
    const tab = page.getByTestId("mission-panel-info").getByTestId("viewer-tab-notes.md");
    await expect(tab).toBeVisible();

    await page.setViewportSize(UPRIGHT);
    await page.getByTestId("pane-tab-info").tap();
    await expect(tab).toBeVisible();
    await page.getByTestId("pane-tab-terminal").tap();
    await expect(tab).toBeHidden();
    await page.getByTestId("pane-tab-info").tap();
    await expect(tab).toBeVisible();

    // Back to columns from the phone's Info tab: Mission shows the same document.
    await page.setViewportSize(LANDSCAPE);
    await expect(tab).toBeVisible();
    await typeAndTurn(page);
  });

  test("columns: header, tab row, pane heads and viewer controls are finger-sized", async ({ page }) => {
    await openTask(page);
    await page.getByTestId("folder-tree-row-notes.md").tap();
    await expect(page.getByTestId("smart-viewer-edit")).toBeVisible();
    for (const id of ["task-detail-menu-trigger", "mission-tab-mission", "mission-tab-files", "mission-open-ships-log", "smart-viewer-edit", "smart-viewer-popout", "viewer-tab-close-notes.md", "ft-side-seg-info", "ft-side-seg-viewer"]) {
      // a tablet draws at mouse size: what a finger meets is the box united with its transparent areas
      const touch = await touchOf(page.getByTestId(id));
      expect(Math.round(touch.areaH), `${id} height`).toBeGreaterThanOrEqual(44);
      expect(Math.round(touch.areaW), `${id} width`).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByTestId("task-detail-header").getByTestId("task-detail-subline")).toBeVisible();
    expect(await measure(page, "smallText(12)")).toEqual([]);
  });
});
