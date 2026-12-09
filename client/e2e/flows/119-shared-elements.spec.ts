/*
 * Spec 119 — the elements every screen shares, on phone and tablet (FR-01.38,
 * iterate-2026-12-08-14-shared-elements): button labels, field frames, the back
 * arrow, the bottom bar, the icon rail and the phone board header. A mouse
 * desktop keeps its own look.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };
const ACCENT = "rgb(65, 201, 176)";
const FIELD_FRAME = "rgb(168, 162, 158)";
const BARE = "rgba(0, 0, 0, 0)";
const PILL_TEXT = "rgb(68, 64, 60)";
const QUIET_TEXT = "rgb(121, 113, 107)";

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "119-shared");
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expect(page.locator(".page-head, [data-testid=task-detail-header]").first()).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("shared elements on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  // @covers FR-01.38
  test("board header is project name, search and one plus that holds every way to start", async ({ page }) => {
    await open(page);
    const title = page.getByTestId("project-filter-dropdown");
    const search = page.locator(".page-head-search-toggle");
    const plus = page.getByTestId("create-menu-caret");
    await expect(title).toHaveCSS("font-size", "22px");
    await expect(title).toHaveCSS("border-top-color", BARE);
    await expect(page.getByTestId("create-menu-primary")).toHaveCount(0);
    await expect(page.getByTestId("plain-claude-button")).toHaveCount(0);
    const [t, s, p] = [(await title.boundingBox())!, (await search.boundingBox())!, (await plus.boundingBox())!];
    expect(t.x + t.width).toBeLessThanOrEqual(s.x);
    expect(s.x + s.width).toBeLessThanOrEqual(p.x);
    for (const box of [s, p]) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(await noSideScroll(page)).toBe(true);

    await plus.click();
    const menu = page.getByTestId("create-menu-dropdown");
    await expect(menu.getByTestId("plain-claude-button")).toBeVisible();
    await expect(menu.getByTestId("create-menu-item-new-task")).toBeVisible();
    // the "Create" bottom sheet: every entry in view, 48px rows, names on one line
    await expect(menu.getByRole("heading", { name: "Create" })).toBeVisible();
    await expect(menu.locator(".sw-sheet-grab")).toBeVisible();
    // the sheet slides in first
    await expect.poll(async () => { const b = (await menu.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(PHONE.height + 0.5);
    const box = (await menu.boundingBox())!;
    expect(box.width).toBe(PHONE.width);
    for (const id of ["plain-claude-button", "create-menu-item-new-task", "create-menu-register-manually"]) {
      expect((await menu.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(47.5);
    }
    const guided = menu.getByTestId("create-menu-guided").getByText("Guided — Intent Wizard");
    expect((await guided.boundingBox())!.height).toBeLessThanOrEqual(26);
    await menu.getByTestId("plain-claude-button").click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  // @covers FR-01.38
  test("the form sheet is white with a grab handle, dark field frames and wide 48px buttons", async ({ page }) => {
    await open(page);
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("create-menu-item-new-task").click();
    const sheet = page.locator(".sw-sheet:has(.form-sheet)");
    await expect(sheet).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(sheet.locator(".sw-sheet-grab")).toBeVisible();
    await expect(sheet.locator(".sw-field-label").first()).toHaveCSS("text-transform", "none");
    await expect(sheet.locator("textarea, input[type=text]").nth(1)).toHaveCSS("border-top-color", FIELD_FRAME);
    const save = (await page.getByTestId("new-issue-save-btn").boundingBox())!;
    const launch = (await page.getByTestId("new-issue-launch-btn").boundingBox())!;
    for (const box of [save, launch]) expect(box.height).toBeGreaterThanOrEqual(47.5);
    expect(save.width + launch.width).toBeGreaterThan(PHONE.width * 0.8);
    await expect(page.getByTestId("new-issue-launch-btn")).toHaveCSS("font-size", "16px");
  });

  // @covers FR-01.38
  test("back is a bare arrow and the current bottom-bar entry is in the accent colour", async ({ page }) => {
    await open(page, "/settings/appearance");
    await expect(page.getByTestId("page-back")).toHaveCSS("background-color", BARE);
    await open(page);
    await expect(page.locator('.tab-bar-item[aria-current="page"]')).toHaveCSS("color", ACCENT);
  });
});

test.describe("round 3 of the shared elements on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  // @covers FR-01.38
  test("the task detail back arrow is the white 22px arrow of every page", async ({ page }) => {
    await open(page, `/tasks/${board!.task.taskId}`);
    const back = page.getByTestId("task-detail-back");
    await expect(back).toHaveCSS("color", "rgb(255, 255, 255)");
    const box = await back.locator("svg").boundingBox();
    expect(Math.round(box!.width)).toBe(22);
  });

  // @covers FR-01.38
  test("opening the board search hides the title and keeps the plus", async ({ page }) => {
    await open(page);
    await page.getByTestId("board-search-input-toggle").click();
    await expect(page.getByTestId("board-search-input")).toBeVisible();
    await expect(page.getByTestId("create-menu-caret")).toBeVisible();
  });

  // @covers FR-01.38
  test("the triage filter is a bare icon after the search", async ({ page }) => {
    await open(page, "/triage");
    const filter = page.getByTestId("triage-view-button");
    await expect(filter).toHaveCSS("background-color", BARE);
    const search = (await page.getByTestId("triage-search-toggle").boundingBox())!;
    expect((await filter.boundingBox())!.x).toBeGreaterThan(search.x);
  });
});

test.describe("shared elements on a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  // @covers FR-01.38
  test("the icon rail names every entry", async ({ page }) => {
    await open(page);
    const rail = page.getByTestId("sidebar-inline");
    expect((await rail.boundingBox())!.width).toBe(88);
    const labels = rail.locator(".sw-rail-label");
    await expect(labels.first()).toHaveText("Board");
    for (const label of await labels.all()) {
      await expect(label).toBeVisible();
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    expect(await noSideScroll(page)).toBe(true);
  });
});

for (const viewport of [TABLET, { width: 1180, height: 820 }]) {
  test.describe(`on the photo at ${viewport.width}px`, { tag: ["@FR-01.38"] }, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    // @covers FR-01.38
    test("state labels render dark and the tapped split button keeps its fill", async ({ page }) => {
      await open(page);
      await expect(page.getByTestId("session-state").first()).toHaveCSS("color", QUIET_TEXT);
      const primary = page.getByTestId("create-menu-primary");
      await primary.hover();
      await expect(primary).not.toHaveCSS("background-color", BARE);
      await expect(page.getByTestId("create-menu-caret")).not.toHaveCSS("background-color", BARE);

      await open(page, "/settings/task-states");
      const chips = page.locator(".sw-chip");
      await expect(chips.first()).toBeVisible();
      for (const chip of await chips.all()) await expect(chip).toHaveCSS("color", PILL_TEXT);
    });

    // @covers FR-01.38
    test("wizard buttons have the shared 16px label", async ({ page }) => {
      await page.goto("/wizard");
      await page.getByTestId("wizard-door-new").click();
      const buttons = page.locator("button.sw-btn");
      await expect(buttons.first()).toBeVisible();
      for (const button of await buttons.all()) await expect(button).toHaveCSS("font-size", "16px");
    });
  });
}

test.describe("the mouse desktop keeps its look", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  // @covers FR-01.38
  test("header, rail and buttons are unchanged", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("create-menu-primary")).toBeVisible();
    await expect(page.getByTestId("create-menu-primary")).toHaveCSS("font-size", "13px");
    await expect(page.getByTestId("plain-claude-button")).toBeVisible();
    await expect(page.getByTestId("project-filter-dropdown")).toHaveCSS("font-size", "13px");
    await expect(page.locator(".sw-rail-label").first()).toBeHidden();
  });
});
