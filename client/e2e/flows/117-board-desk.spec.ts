/*
 * Spec 117 — the Task Board on the desktop (FR-01.38,
 * iterate-2026-12-08-2-board-desk), against the real server.
 *
 * Desktop: columns of 300 to 400px centred as a group, lanes of one-line strips
 * that collapse and hide, list rows on a darker ground. Every width: New task
 * and Plain Claude open without a picker opening by itself.
 */
import { test, expect, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { PIPELINE_RUN_ID as RUN_ID, seedPipeline } from "../helpers/pipeline-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const TABLET_WIDE = { width: 1180, height: 820 };
const DESKTOP = { width: 1440, height: 900 };
const LANES = ["task-board-pipelines-lane", "task-board-campaigns-lane"];

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "117-board");
  seedCampaigns(board.project.path, [{ slug: "desk-demo", status: "active", total: 3, done: 1 }]);
  seedPipeline(board.project.path);
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page, path = "/"): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId("task-board-page")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Show "All projects" from the next load on (the fixture pins one project). */
async function allProjects(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.removeItem("webui.activeProjectId"));
}

/** Nothing opened by itself: no menu or list, and the focus is in the dialog. */
async function expectQuietDialog(page: Page, mode: "new-task" | "new-plain"): Promise<void> {
  const dialog = page.getByTestId(`new-issue-modal-${mode}`);
  await expect(dialog).toBeVisible();
  // the menu's own focus hand-back runs a tick after it closes
  await page.waitForTimeout(300);
  await expect(page.locator('[role="menu"], [role="listbox"]')).toHaveCount(0);
  expect(
    await dialog.evaluate((el) => el.contains(document.activeElement) && document.activeElement!.tagName !== "SELECT"),
  ).toBe(true);
}

async function openFromCascade(page: Page): Promise<void> {
  const { projectId } = board!.project;
  await page.getByTestId("plain-cascade-trigger").click();
  await page.getByTestId(`plain-cascade-project-${projectId}`).click();
  await expectQuietDialog(page, "new-plain");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-issue-modal-new-plain")).toHaveCount(0);

  await page.getByTestId("create-menu-cascade-trigger").click();
  await page.getByTestId(`create-menu-cascade-project-${projectId}`).press("Enter");
  await page.getByTestId(`create-menu-cascade-action-${projectId}-new-task`).press("Enter");
  await expectQuietDialog(page, "new-task");
  // a space typed next reaches the form, not a menu behind it
  await page.keyboard.press("Space");
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-issue-modal-new-task")).toHaveCount(0);
}

test.describe("board on the desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("the three columns are 300 to 400px wide and centred as a group", async ({ page }) => {
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      const g = await page.getByTestId("task-board-columns").evaluate((rail) => {
        const r = rail.getBoundingClientRect();
        const cols = [...rail.children].map((c) => c.getBoundingClientRect());
        return {
          widths: cols.map((c) => c.width),
          left: cols[0].left - r.left,
          right: r.right - cols[cols.length - 1].right,
          bottom: r.bottom - cols[0].bottom,
          overflow: rail.scrollWidth - rail.clientWidth,
        };
      });
      expect(g.widths).toHaveLength(3);
      for (const w of g.widths) {
        expect(w).toBeGreaterThanOrEqual(300);
        expect(w).toBeLessThanOrEqual(400);
      }
      expect(Math.abs(g.left - g.right)).toBeLessThanOrEqual(2);
      expect(Math.round(g.bottom)).toBe(24);
      expect(g.overflow).toBeLessThanOrEqual(0);
    }
  });

  test("each pipeline and campaign is one line until it is opened", async ({ page }) => {
    await open(page);
    for (const id of [`pipeline-strip-${RUN_ID}-toggle`, "campaign-strip-desk-demo-toggle"]) {
      const strip = page.getByTestId(id);
      await expect(strip).toHaveAttribute("aria-expanded", "false");
      expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(48);
    }
    await expect(page.getByTestId("campaign-lane-card-desk-demo")).toHaveCount(0);
    await page.getByTestId("campaign-strip-desk-demo-toggle").click();
    await expect(page.getByTestId("campaign-lane-card-desk-demo")).toBeVisible();
    // the opened campaign stays open after a reload
    await page.reload();
    await expect(page.getByTestId("campaign-lane-card-desk-demo")).toBeVisible();
  });

  test("a lane collapses to one line and hides through the filter, both remembered", async ({ page }) => {
    await open(page);
    for (const lane of LANES) await page.getByTestId(`${lane}-collapse`).click();
    await page.reload();
    for (const lane of LANES) {
      await expect(page.getByTestId(`${lane}-collapse`)).toHaveAttribute("aria-expanded", "false");
      expect((await page.getByTestId(lane).boundingBox())!.height).toBeLessThanOrEqual(52);
    }
    await page.getByTestId("board-lane-filter-trigger").click();
    await page.getByTestId("board-lane-filter-item-campaigns").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByTestId("task-board-pipelines-lane")).toBeVisible();
    await expect(page.getByTestId("task-board-campaigns-lane")).toHaveCount(0);
    await expect(page.getByTestId("board-lane-filter-dot")).toBeVisible();
    await page.getByTestId("board-lane-filter-trigger").click();
    await page.getByTestId("board-lane-filter-all").click();
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible();
    await expect(page.getByTestId("board-lane-filter-dot")).toHaveCount(0);
    // the pipelines lane hides on its own as well
    await page.getByTestId("board-lane-filter-trigger").click();
    await page.getByTestId("board-lane-filter-item-pipelines").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible();
    await expect(page.getByTestId("task-board-pipelines-lane")).toHaveCount(0);
    await expect(page.getByTestId("board-lane-filter-dot")).toBeVisible();
  });

  test("the list keeps its columns and sorts, with rows on a darker ground", async ({ page }) => {
    await open(page, "/?view=list");
    for (const col of ["title", "state", "phase", "commit", "updated", "actions"]) {
      await expect(page.getByTestId(`task-list-header-${col}`)).toBeVisible();
    }
    const row = page.getByTestId(`task-list-row-${board!.task.taskId}`);
    await page.mouse.move(0, 0);
    await expect(row.locator("td").first()).toHaveCSS("background-color", "rgb(243, 241, 238)");
    await expect(page.getByTestId("task-list-header-state")).toHaveCSS("background-color", "rgb(250, 250, 249)");
    await expect(page.getByTestId(`task-list-cell-${board!.task.taskId}-updated`)).toHaveCSS("color", "rgb(68, 64, 60)");
    await row.hover();
    await expect(row.locator("td").first()).toHaveCSS("background-color", "rgb(231, 229, 228)");
    await page.getByTestId("task-list-header-title").getByRole("button").click();
    await expect(page.getByTestId("task-list-header-title")).toHaveAttribute("data-sort-dir", "asc");
  });

  test("the header search filters through the shell's search button", async ({ page }) => {
    await open(page);
    await page.getByTestId("task-board-header").getByRole("button", { name: /Filter tasks/ }).click();
    await page.getByTestId("board-search-input").fill("no such task");
    await expect(page.getByTestId("task-board-no-filter-matches")).toBeVisible();
  });

  test("New task and Plain Claude open without a picker opening by itself", async ({ page }) => {
    await open(page);
    await page.getByTestId("plain-claude-button").click();
    await expectQuietDialog(page, "new-plain");
    await page.keyboard.press("Escape");
    await page.getByTestId("create-menu-primary").click();
    await expectQuietDialog(page, "new-task");
    await page.keyboard.press("Escape");
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("create-menu-item-new-task").click();
    await expectQuietDialog(page, "new-task");
    // typing a space must reach the title, not a menu behind the dialog
    await page.keyboard.type("a b");
    await expect(page.getByTestId("new-issue-title-input")).toHaveValue("a b");
    await expect(page.locator('[role="menu"]')).toHaveCount(0);

    await allProjects(page);
    await open(page);
    await openFromCascade(page);
  });
});

for (const [name, viewport] of [["820", TABLET], ["1180", TABLET_WIDE]] as const) {
  test.describe(`board on a tablet at ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ hasTouch: true, isMobile: true, viewport });

    test(`the lane filter, lanes, list and dialog keep 44px targets (${name})`, async ({ page }) => {
      await open(page);
      expect(await measure(page, "smallTargets(44)")).toEqual([]);
      await page.getByTestId("board-lane-filter-trigger").click();
      await expect(page.getByTestId("board-lane-filter")).toBeVisible();
      expect(await measure(page, "smallTargets(44)")).toEqual([]);
      await page.keyboard.press("Escape");
      await open(page, "/?view=list");
      expect(await measure(page, "smallText(12)")).toEqual([]);
      expect(await measure(page, "smallTargets(44)")).toEqual([]);
      await page.getByTestId("plain-claude-button").click();
      await expectQuietDialog(page, "new-plain");
      expect(await measure(page, "smallFields(16)")).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });

    test(`New task and Plain Claude from the project menus stay quiet (${name})`, async ({ page }) => {
      await allProjects(page);
      await open(page);
      await openFromCascade(page);
    });

    test(`turning the tablet keeps an opened strip and what was typed (${name})`, async ({ page }) => {
      await open(page);
      await page.getByTestId("campaign-strip-desk-demo-toggle").click();
      await page.getByTestId("create-menu-primary").click();
      await page.getByTestId("new-issue-title-input").fill("typed before turning");
      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await expect(page.getByTestId("new-issue-title-input")).toHaveValue("typed before turning");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("campaign-lane-card-desk-demo")).toBeVisible();
    });
  });
}

test.describe("board on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("New task and Plain Claude open on a phone without a picker opening by itself", async ({ page }) => {
    await open(page);
    // a phone starts everything from the Create sheet behind the "+"
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("plain-claude-button").click();
    await expectQuietDialog(page, "new-plain");
    await page.getByTestId("new-issue-modal-new-plain").getByRole("button", { name: "Close" }).click();
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("create-menu-item-new-task").click();
    await expectQuietDialog(page, "new-task");

    await allProjects(page);
    await open(page);
    const { projectId } = board!.project;
    await page.getByTestId("create-menu-cascade-trigger").click();
    await page.getByTestId("plain-cascade-trigger").click();
    await page.getByTestId(`plain-cascade-project-${projectId}`).click();
    await expectQuietDialog(page, "new-plain");
    await page.getByTestId("new-issue-modal-new-plain").getByRole("button", { name: "Close" }).click();
    await page.getByTestId("create-menu-cascade-trigger").click();
    await page.getByTestId(`create-menu-cascade-project-${projectId}`).click();
    await page.getByTestId(`create-menu-cascade-action-${projectId}-new-task`).click();
    await expectQuietDialog(page, "new-task");
  });
});

for (const [name, viewport, touch] of [["390", PHONE, true], ["1180", TABLET_WIDE, true], ["1440", DESKTOP, false]] as const) {
  test.describe(`an opened panel at ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test(`is one card with its actions in view and closes from its X (${name})`, async ({ page }) => {
      seedCampaigns(board!.project.path, [{ slug: "desk-demo", status: "active", total: 5, done: 2 }]);
      await open(page);
      await page.getByTestId("campaign-strip-desk-demo-toggle").click();
      const card = page.getByTestId("campaign-lane-card-desk-demo");
      await expect(card).toHaveCSS("border-top-width", "0px");
      const last = card.getByRole("button").last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => {
          const el = document.querySelector(".scene-fore")!;
          return el.scrollHeight - el.clientHeight;
        }),
      ).toBeLessThanOrEqual(0);
      // opened, the line drops its button: the card carries the action
      await expect(page.getByTestId("campaign-strip-desk-demo").getByTestId("strip-campaign-step-launch-desk-demo")).toBeHidden();
      // one bordered row per step
      await expect(card.getByTestId(/^campaign-step-S/).first()).toHaveCSS("border-top-width", "1px");
      const close = page.getByTestId("campaign-strip-desk-demo-close");
      expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(touch ? 44 : 32);
      await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
      const next = page.getByTestId(/^master-card-continue-/);
      await expect(next).toBeVisible();
      await expect(next).toHaveText("Launch design");
      await expect(page.getByTestId(`master-card-progress-${RUN_ID}`)).toContainText("phases done");
      await expect(page.getByTestId(`strip-continue-${RUN_ID}`)).toBeHidden();
      await expect(page.getByTestId(`master-card-children-${RUN_ID}`).locator("li.lane-step").first()).toHaveCSS("border-top-width", "1px");
      expect(await next.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      if (touch) expect(await measure(page, "smallTargets(44)")).toEqual([]);
      if (name === "1180") await expect(page.locator(".page-head .fit-label").first()).toBeVisible();
      await close.click();
      await expect(card).toHaveCount(0);
      const spill = await page.evaluate(() => {
        const el = document.querySelector(".scene-fore")!;
        return el.scrollHeight - el.clientHeight;
      });
      expect(spill).toBeLessThanOrEqual(0);
    });
  });
}

test.describe("board list on an upright tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true });

  test("keeps the Commit column and the green Launch", async ({ page }) => {
    await open(page, "/?view=list");
    await expect(page.getByTestId("task-list-header-commit")).toBeVisible();
    await expect(page.getByTestId("terminal-launch-solid-launch").first()).toHaveAttribute("data-color", "green");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await measure(page, "smallTargets(44)")).toEqual([]);
  });
});

for (const [name, viewport, touch] of [["390", PHONE, true], ["1180", TABLET_WIDE, true], ["1440", DESKTOP, false]] as const) {
  test.describe(`the closed campaign line at ${name}`, { tag: ["@FR-01.38"] }, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test(`carries the button that launches or starts, beside the toggle (${name})`, async ({ page }) => {
      await open(page);
      const strip = page.getByTestId("campaign-strip-desk-demo");
      const button = strip.getByRole("button", { name: /^Launch / });
      await expect(button).toBeVisible();
      expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(52);
      if (touch) {
        // 32px drawn, 44px to the finger
        const box = (await button.boundingBox())!;
        const hit = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("data-testid"),
          [box.x + box.width / 2, box.y - 5],
        );
        expect(hit).toContain("strip-campaign-step-launch-");
      }
      await button.click();
      await expect(page.getByRole("dialog")).toContainText("/shipwright-iterate");
      await expect(page.getByTestId("campaign-strip-desk-demo-toggle")).toHaveAttribute("aria-expanded", "false");
    });
  });
}

test.describe("a long campaign list beside an opened pipeline", { tag: ["@FR-01.33"] }, () => {
  test.use({ viewport: DESKTOP });

  test("keeps the closed campaigns within two fifths of the window and scrolls them", async ({ page }) => {
    seedCampaigns(
      board!.project.path,
      Array.from({ length: 12 }, (_, i) => ({ slug: `many-${i + 1}`, status: "active" as const, total: 2, done: 0 })),
    );
    await open(page);
    await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
    await expect(page.getByTestId(`master-card-children-${RUN_ID}`)).toBeVisible();
    const list = page.getByTestId("task-board-campaigns-scroll");
    await expect(page.getByTestId("campaign-strip-many-12")).toHaveCount(1);
    const g = await list.evaluate((el) => ({ shown: el.clientHeight, all: el.scrollHeight, overflow: getComputedStyle(el).overflowY }));
    expect(g.shown).toBeLessThanOrEqual(DESKTOP.height * 0.4 + 1);
    expect(g.all).toBeGreaterThan(g.shown);
    expect(g.overflow).toBe("auto");
    // an opened campaign still lifts the cap
    await page.getByTestId("campaign-strip-many-1-toggle").click();
    await expect.poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });
});
