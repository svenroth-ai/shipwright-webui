/*
 * Spec 116b — control sizes of the Task Board on touch (FR-01.38,
 * iterate-2026-12-08-1-board-phone): everything a finger can press is drawn at
 * least 32px, on cards, in opened lanes, the list table and the dialogs. A mouse
 * desktop keeps its sizes. Also: Edit says when its task is deleted elsewhere.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { apiUrl } from "../helpers/env";
import { patchStoreRow } from "../helpers/isolated-store";
import { PIPELINE_RUN_ID as RUN_ID, seedPipeline } from "../helpers/pipeline-fixture";

const TABLET = { width: 820, height: 1180 };
const BARE = "rgba(0, 0, 0, 0)";
const FILLED = "rgb(245, 245, 244)";

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "116b-sizes");
  seedCampaigns(board.project.path, [{ slug: "sizes-demo", status: "active", total: 3, done: 1 }]);
  seedPipeline(board.project.path);
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("task-board-page")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Controls drawn smaller than 32px inside `scope`, named so a failure says which. A card title link is stretched over the whole card, so its text box is not its tap area. */
const smallControls = (page: Page, scope: string) =>
  page.locator(scope).first().evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, a[href], summary, select, [role=menuitem], [role=radio]")]
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest(".sr-only") && !el.matches(".task-card-link, .lc-name-link"))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && (box.height < 31.5 || box.width < 31.5))
      .map(({ el, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${el.getAttribute("data-testid") ?? el.textContent}`),
  );

const PAGE = '[data-testid="task-board-page"]';

async function chooseTabletView(page: Page, name: 'Board' | 'List') {
  await page.getByRole('button', { name: 'View and filters' }).tap();
  const sheet = page.getByTestId('board-filter-sheet');
  await sheet.getByRole('radio', { name, exact: true }).tap();
  await sheet.getByTestId('filter-sheet-done').tap();
}

test.describe("touch sizes on a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("cards show a 32px Launch and menu button with a 44px tap area", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    const card = page.getByTestId(`task-card-${taskId}`);
    const menu = card.getByTestId(`task-card-menu-${taskId}`);
    expect((await menu.boundingBox())!).toMatchObject({ width: 32, height: 32 });
    await expect(menu).toHaveCSS("background-color", BARE);
    const launch = card.getByTestId(`task-card-actions-${taskId}`).getByRole("button");
    expect((await launch.boundingBox())!.height).toBe(32);
    // the tap area reaches 44px: 5px above the drawn button still hits it
    for (const button of [launch, menu]) {
      const box = (await button.boundingBox())!;
      const hit = await button.evaluate(
        (el, [x, y]) => el.contains(document.elementFromPoint(x!, y!)),
        [box.x + box.width / 2, box.y - 5],
      );
      expect(hit).toBe(true);
    }
    expect(await smallControls(page, PAGE)).toEqual([]);
  });

  test("the menu button is filled only while its menu is open, on cards and list rows", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    for (const [view, id] of [["Board", `task-card-menu-${taskId}`], ["List", `task-list-menu-${taskId}`]] as const) {
      await chooseTabletView(page, view);
      const menu = page.getByTestId(id);
      await expect(menu).toHaveCSS("background-color", BARE);
      await menu.click();
      await expect(menu).toHaveCSS("background-color", FILLED);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCSS("background-color", BARE);
    }
  });

  test("opened lane cards, the list table and the dialogs have no small control", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    await page.getByTestId("campaign-strip-sizes-demo-toggle").click();
    await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
    await expect(page.getByTestId("campaign-lane-card-sizes-demo")).toBeVisible();
    expect(await smallControls(page, PAGE)).toEqual([]);

    await chooseTabletView(page, 'List');
    await expect(page.getByTestId("task-list-view")).toBeVisible();
    expect(await smallControls(page, '[data-testid="task-list-view"]')).toEqual([]);
    await chooseTabletView(page, 'Board');

    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-edit-${taskId}`).click();
    await expect(page.getByTestId("edit-task-modal-body")).toBeVisible();
    expect(await smallControls(page, '[data-testid="edit-task-modal"]')).toEqual([]);
  });
});

test.describe("phone list sizing", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("bounds a long phase label inside the phone list without obscuring the row actions", async ({ page, request }) => {
    const { taskId } = board!.task;
    const label = "Compliance review with a custom phase label that exceeds the available phone width";
    patchStoreRow(taskId, { phase: "compliance", phaseLabel: label });
    const refreshed = await request.patch(`/api/external/tasks/${taskId}`, { data: { tags: [] } });
    expect(refreshed.ok()).toBe(true);
    await page.goto("/?view=list");
    const row = page.getByTestId(`task-list-row-${taskId}`);
    const phase = row.getByTestId(`task-list-phase-${taskId}`);
    await expect(phase).toHaveText(label);
    await expect(phase).toHaveAttribute("title", `Phase: ${label}`);
    await expect(phase.locator("svg.lucide-layers")).toBeVisible();
    const meta = (await row.locator(".phone-list-meta").boundingBox())!;
    const chip = (await phase.boundingBox())!;
    expect(chip.x).toBeGreaterThanOrEqual(meta.x);
    expect(chip.x + chip.width).toBeLessThanOrEqual(meta.x + meta.width + 0.5);
    const launch = row.getByTestId(`task-list-launch-${taskId}`).getByRole("button");
    await expect(launch).toContainText("Launch");
    await launch.click({ trial: true });
    await row.getByTestId(`task-card-menu-${taskId}`).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
});

for (const viewport of [TABLET, { width: 1440, height: 900 }]) {
  test.describe(`table list sizing at ${viewport.width}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: viewport === TABLET });

    test("keeps actions in view with a long persisted phase label", async ({ page, request }) => {
      const { taskId } = board!.task;
      const label = "Extended compliance review ".repeat(25).trim();
      patchStoreRow(taskId, { phase: "compliance", phaseLabel: label });
      expect((await request.patch(`/api/external/tasks/${taskId}`, { data: { tags: [] } })).ok()).toBe(true);
      await page.goto("/?view=list");
      const row = page.getByTestId(`task-list-row-${taskId}`);
      const phase = row.getByTestId(`task-list-phase-${taskId}`);
      await expect(phase).toHaveText(label);
      await expect(phase.locator("svg.lucide-layers")).toBeVisible();
      const list = (await page.getByTestId("task-list-view").boundingBox())!;
      const actions = (await row.getByTestId(`task-list-cell-${taskId}-actions`).boundingBox())!;
      expect(actions.x + actions.width).toBeLessThanOrEqual(list.x + list.width + 0.5);
      await row.getByTestId(`task-list-launch-${taskId}`).getByRole("button").click({ trial: true });
      await row.getByTestId(`task-list-menu-${taskId}`).click();
      await expect(page.getByRole("menu")).toBeVisible();
    });
  });
}

test.describe("Edit on a task deleted elsewhere", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("says so and cannot be saved", async ({ page, request }) => {
    const { taskId } = board!.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-edit-${taskId}`).click();
    await expect(page.getByTestId("edit-task-save")).toBeEnabled();
    await request.delete(apiUrl(`/api/external/tasks/${taskId}`));
    await expect(page.getByTestId("edit-task-deleted")).toBeVisible();
    await expect(page.getByTestId("edit-task-save")).toBeDisabled();
  });
});

test.describe("sizes on a mouse desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("stay as they were", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    const card = page.getByTestId(`task-card-${taskId}`);
    expect((await card.getByTestId(`task-card-actions-${taskId}`).getByRole("button").boundingBox())!.height).toBeLessThan(26);
    const menu = card.getByTestId(`task-card-menu-${taskId}`);
    expect((await menu.boundingBox())!.width).toBeLessThan(30);
    await expect(menu).toHaveCSS("background-color", BARE);
  });
});
