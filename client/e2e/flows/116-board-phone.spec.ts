/*
 * Spec 116 — the Task Board on phone and tablet (FR-01.38,
 * iterate-2026-12-08-1-board-phone), against the real server.
 *
 * Phone: one column with a switch and swipe, move + Undo, filter sheet, forms
 * as full-height sheets. Phone and tablet: lanes collapse and hide (remembered),
 * narrow bottom gap. Desktop: unchanged.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { cleanupBoard, seedBoard, type BoardFixture } from "../helpers/board-fixture";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { apiUrl } from "../helpers/env";
import { PIPELINE_RUN_ID as RUN_ID, seedPipeline } from "../helpers/pipeline-fixture";
import { measure } from "../helpers/touch-measure";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1440, height: 900 };

let board: BoardFixture | undefined;
test.beforeEach(async ({ page, request }) => {
  board = await seedBoard(page, request, "116-board");
  seedCampaigns(board.project.path, [{ slug: "board-demo", status: "active", total: 3, done: 1 }]);
  seedPipeline(board.project.path);
});
test.afterEach(async ({ request }) => {
  await cleanupBoard(request, board);
  board = undefined;
});

async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("task-board-page")).toBeVisible();
  await expect(page.getByTestId("task-board-campaigns-lane").or(page.getByTestId("phone-board-filter")).first()).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

async function swipe(page: Page, testId: string, dx: number): Promise<void> {
  const box = (await page.getByTestId(testId).boundingBox())!;
  const y = box.y + box.height - 40;
  const from = box.x + box.width / 2 - dx / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + (dx * i) / 8, y }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** Wait out the sheet's slide-in before measuring what is inside it. */
async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

async function expectTouchClean(page: Page): Promise<void> {
  expect(await measure(page, "smallText(12)")).toEqual([]);
  expect(await measure(page, "smallFields(16)")).toEqual([]);
  expect(await measure(page, "smallTargets(44)")).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

const column = (page: Page, name: RegExp) => page.getByTestId("phone-board-columns").getByRole("radio", { name });

async function expectLanesRemembered(page: Page): Promise<void> {
  for (const lane of ["task-board-pipelines-lane", "task-board-campaigns-lane"]) {
    await page.getByTestId(`${lane}-collapse`).click();
  }
  await page.reload();
  for (const lane of ["task-board-pipelines-lane", "task-board-campaigns-lane"]) {
    await expect(page.getByTestId(`${lane}-collapse`)).toHaveAttribute("aria-expanded", "false");
    expect((await page.getByTestId(lane).boundingBox())!.height, `${lane} is one line`).toBeLessThanOrEqual(52);
  }
}

test.describe("board on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("shows one column; the switch and a swipe change it", async ({ page }) => {
    await open(page);
    const pane = page.getByTestId("phone-board-pane");
    await expect(pane).toHaveAttribute("data-board-column", "backlog");
    await expect(pane.getByText("116-board task")).toBeVisible();
    const seg = (await page.getByTestId("phone-board-columns").boundingBox())!;
    const card = (await page.getByTestId(`task-card-${board!.task.taskId}`).boundingBox())!;
    expect(Math.round(card.y - (seg.y + seg.height))).toBe(20);
    await swipe(page, "phone-board-pane", -200);
    await expect(pane).toHaveAttribute("data-board-column", "in_progress");
    await expect(column(page, /In progress/)).toHaveAttribute("aria-checked", "true");
    await swipe(page, "phone-board-pane", 200);
    await expect(column(page, /Backlog/)).toHaveAttribute("aria-checked", "true");
    await column(page, /Done/).click();
    await expect(pane).toHaveAttribute("data-board-column", "done");
  });

  test("a card moved from its menu can be put back with Undo", async ({ page, request }) => {
    const { taskId } = board!.task;
    const read = async () => {
      const res = await request.get(apiUrl(`/api/external/tasks/${taskId}`));
      const body = (await res.json()) as { task: { state: string; boardColumn?: string } };
      return `${body.task.state}/${body.task.boardColumn ?? "unset"}`;
    };
    await open(page);
    const before = (await read()).split("/")[0];
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    // the whole menu fits on screen, Delete included
    await settled(page.getByTestId("task-card-action-sheet"));
    await expect(page.getByTestId(`task-card-delete-${taskId}`)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("task-card-action-cancel")).toBeInViewport({ ratio: 1 });
    await page.getByTestId(`task-card-movecol-trigger-${taskId}`).click();
    await expect(page.getByTestId(`task-card-movecol-in_progress-${taskId}`)).toHaveText("In progress");
    await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).click();
    await expect(page.getByTestId("undo-toast")).toContainText("to In progress");
    await expect.poll(read).toBe(`${before}/in_progress`);
    await page.getByTestId("undo-toast").getByRole("button", { name: "Undo" }).click();
    await expect.poll(read).toBe(`${before}/backlog`);
    await expect(page.getByTestId("phone-board-pane").getByText("116-board task")).toBeVisible();
  });

  test("the filter sheet carries the title-bar controls and filters the column", async ({ page }) => {
    await open(page);
    await page.getByTestId("phone-board-filter").click();
    const sheet = page.getByTestId("board-filter-sheet");
    await settled(sheet);
    for (const name of ["View", "Session state", "Task state", "Tags", "Lanes"]) {
      await expect(sheet.getByRole("group", { name }).or(sheet.getByRole("radiogroup", { name })).first()).toBeVisible();
    }
    await expect(sheet.getByTestId("filter-sheet-density")).toBeVisible();
    for (const id of ["filter-sheet-view", "filter-sheet-density"]) {
      await expect(sheet.getByTestId(id).getByRole("radio", { checked: true })).toHaveCSS("font-weight", "600");
    }
    await expectTouchClean(page);
    // the shared switch: its knob rests inside the track
    const knob = await sheet.getByTestId("filter-sheet-hide-campaigns").evaluate((el) => getComputedStyle(el, "::before").transform);
    expect(knob).toBe("none");
    await sheet.getByTestId("filter-sheet-session-done").click();
    // two buttons of equal width at the foot
    const [clear, done] = await Promise.all(["filter-sheet-clear", "filter-sheet-done"].map((id) => sheet.getByTestId(id).boundingBox()));
    expect(Math.abs(clear!.width - done!.width)).toBeLessThanOrEqual(1);
    await sheet.getByTestId("filter-sheet-done").click();
    await expect(page.getByTestId("phone-board-filter")).toHaveAttribute("data-active", "true");
    await expect(page.getByTestId("phone-board-active")).toContainText("1 filter active");
    await expect(page.getByText("116-board task")).toHaveCount(0);
    await page.getByTestId("phone-board-filter").click();
    await sheet.getByTestId("filter-sheet-clear").click();
    await sheet.getByTestId("filter-sheet-view").getByRole("radio", { name: "List" }).click();
    await sheet.getByTestId("filter-sheet-done").click();
    await expect(page.getByTestId("phone-board-pane")).toHaveCount(0);
    await expect(page.getByText("116-board task")).toBeVisible();
  });

  test("lanes are one-line strips that collapse and stay collapsed", async ({ page }) => {
    await open(page);
    const strip = page.getByTestId("campaign-strip-board-demo-toggle");
    await expect(strip).toContainText("1 of 3");
    // a segment per step, as a bar across the bottom of the line
    const bar = strip.locator(".lane-strip-seg");
    await expect(bar.locator("i")).toHaveCount(3);
    await expect(bar.locator('i[data-s="done"]')).toHaveCount(1);
    const [line, drawn] = [(await strip.boundingBox())!, (await bar.boundingBox())!];
    expect(drawn.width).toBeGreaterThan(line.width - 30);
    expect(line.y + line.height - (drawn.y + drawn.height)).toBeLessThanOrEqual(5);
    const edge = (await page.getByTestId("phone-board-columns").boundingBox())!.x;
    expect(Math.abs((await strip.boundingBox())!.x - edge)).toBeLessThanOrEqual(1);
    expect((await strip.boundingBox())!.height).toBeLessThanOrEqual(48);
    await expect(page.getByTestId(`pipeline-strip-${RUN_ID}`).getByRole("button", { name: /Launch design/ })).toBeVisible();
    await expectTouchClean(page);
    await strip.click();
    await expect(page.getByTestId("campaign-lane-card-board-demo")).toBeVisible();
    // a phone line drops the state pill so the name and the button fit
    await expect(page.getByTestId("campaign-strip-board-demo").locator(".lane-strip-state")).toBeHidden();
    await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
    await expectLanesRemembered(page);
  });

  test("an opened card is shown whole, the board area scrolls and the column keeps its room", async ({ page }) => {
    await open(page);
    await page.getByTestId("campaign-strip-board-demo-toggle").click();
    await page.getByTestId(`pipeline-strip-${RUN_ID}-toggle`).click();
    expect((await page.getByTestId("phone-board-pane").boundingBox())!.height).toBeGreaterThan(150);
    // nothing in a lane is cut off
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll(".board-lane-body, [data-testid=task-board-campaigns-scroll]")].map((el) => el.scrollHeight - el.clientHeight),
    );
    for (const hidden of cut) expect(hidden).toBeLessThanOrEqual(1);
    const last = page.getByTestId("campaign-lane-card-board-demo").getByRole("button").last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.querySelector(".scene-fore")!.scrollTop)).toBe(0);
    // the shell below the title bar never grows past the window
    const spill = await page.evaluate(() => {
      const el = document.querySelector(".scene-fore")!;
      return el.scrollHeight - el.clientHeight;
    });
    expect(spill).toBeLessThanOrEqual(0);
  });

  test("a lane hidden in the filter stays hidden, and the filter button says so", async ({ page }) => {
    await open(page);
    await page.getByTestId("phone-board-filter").click();
    await page.getByTestId("filter-sheet-hide-campaigns").click();
    await page.getByTestId("filter-sheet-done").click();
    await expect(page.getByTestId("task-board-campaigns-lane")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("task-board-pipelines-lane")).toBeVisible();
    await expect(page.getByTestId("task-board-campaigns-lane")).toHaveCount(0);
    await expect(page.getByTestId("phone-board-filter")).toHaveAttribute("data-active", "true");
    await expect(page.getByTestId("phone-board-filter")).toHaveAccessibleName(/campaigns hidden/);
    await expect(page.getByTestId("phone-board-active")).toContainText("1 filter active");
    await page.getByTestId("phone-board-clear").click();
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible();
    await expect(page.getByTestId("phone-board-filter")).not.toHaveAttribute("data-active");
  });

  test("the list view groups rows by column with the card's state and Launch button", async ({ page }) => {
    await open(page);
    await page.getByTestId("phone-board-filter").click();
    await page.getByTestId("filter-sheet-view").getByRole("radio", { name: "List" }).click();
    await expect(page.getByTestId("filter-sheet-sort-updated-desc")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("filter-sheet-done").click();
    const { taskId } = board!.task;
    await expect(page.getByRole("region", { name: "Backlog" })).toBeVisible();
    const row = page.getByTestId(`task-list-row-${taskId}`);
    await expect(row.getByTestId("session-state")).toHaveText("Draft");
    // "project · state · time": nothing cut off, and no dot left at a line's edge
    const meta = await row.locator(".phone-list-meta").evaluate((line) => {
      const left = line.getBoundingClientRect().left;
      return [...line.children].map((el) => ({
        cut: el.scrollWidth > el.clientWidth + 1,
        dot: getComputedStyle(el, "::before").content,
        startsLine: Math.abs(el.getBoundingClientRect().left - left) < 1,
        gap: el.previousElementSibling
          ? el.getBoundingClientRect().left - el.previousElementSibling.getBoundingClientRect().right
          : 0,
      }));
    });
    expect(meta).toHaveLength(3);
    expect(meta.map((part) => part.cut)).toEqual([false, false, false]);
    expect(meta.map((part) => part.dot)).toEqual(["none", '"·"', '"·"']);
    // a part is either first on its line (dot clipped) or has the 14px dot gap before it
    for (const part of meta.slice(1)) expect(part.startsLine || Math.abs(part.gap - 14) < 1).toBe(true);
    const launch = row.getByTestId(`task-list-launch-${taskId}`).getByRole("button");
    await expect(launch).toContainText("Launch");
    const menu = (await row.getByTestId(`task-card-menu-${taskId}`).boundingBox())!;
    expect(menu.x + menu.width).toBeLessThanOrEqual(PHONE.width);
    expect((await row.getByTestId(`task-list-title-${taskId}`).boundingBox())!.width).toBeGreaterThan(130);
    await expectTouchClean(page);
  });

  test("the status icon sits on the title's first line and the switch shows which column is on", async ({ page, request }) => {
    const { taskId } = board!.task;
    await request.patch(apiUrl(`/api/external/tasks/${taskId}`), {
      data: { title: "A title long enough to run over two whole lines of a phone card" },
    });
    await open(page);
    const offset = await page.getByTestId(`task-card-${taskId}`).evaluate((card) => {
      const title = card.querySelector(".task-card-title")!;
      const icon = title.previousElementSibling!.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(title).lineHeight);
      return Math.abs(icon.top + icon.height / 2 - (title.getBoundingClientRect().top + line / 2));
    });
    expect(offset).toBeLessThanOrEqual(2);
    const on = column(page, /Backlog/);
    const off = column(page, /Done/);
    await expect(on).toHaveCSS("font-weight", "600");
    await expect(on).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(off).toHaveCSS("font-weight", "500");
    await expect(off).toHaveCSS("color", "rgb(68, 64, 60)");
  });

  test("a lane of closed strips that is cut fades at its edge", async ({ page }) => {
    seedCampaigns(board!.project.path, Array.from({ length: 12 }, (_, i) => ({ slug: `many-${i}`, status: "active" as const, total: 2, done: 0 })));
    await open(page);
    const body = page.getByTestId("task-board-campaigns-lane").locator(".board-lane-body");
    await expect(body).toHaveAttribute("data-more", "true");
    expect(await body.evaluate((el) => getComputedStyle(el).maskImage)).toContain("linear-gradient");
    await body.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(body).not.toHaveAttribute("data-more");
  });

  test("the column reaches down to the tab bar", async ({ page }) => {
    await open(page);
    const gap = await page.evaluate(() => {
      const pane = document.querySelector<HTMLElement>('[data-testid="phone-board-pane"]')!;
      const bar = document.querySelector('[data-testid="tab-bar"]')!;
      return bar.getBoundingClientRect().top - pane.getBoundingClientRect().bottom + parseFloat(getComputedStyle(pane).paddingBottom);
    });
    expect(gap).toBeLessThanOrEqual(12);
  });

  test("a card keeps plain tags and a small Launch button with a large hit area", async ({ page, request }) => {
    const { taskId } = board!.task;
    await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { tags: ["alpha"] } });
    await open(page);
    const tag = page.getByTestId(`task-card-tags-${taskId}`).getByText("#alpha", { exact: true });
    expect(await tag.evaluate((el) => getComputedStyle(el, "::before").content)).toBe("none");
    await expect(tag).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const button = page.getByTestId(`task-card-actions-${taskId}`).getByRole("button").first();
    const height = (await button.boundingBox())!.height;
    expect(height).toBeGreaterThanOrEqual(31);
    expect(height).toBeLessThanOrEqual(36);
    await expectTouchClean(page);
  });

  test("New task and Edit task are full-height sheets with their buttons in reach", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("button", { name: /Edit/ }).click();
    const edit = page.getByTestId("edit-task-modal");
    await expect(edit).toHaveClass(/sw-sheet--bottom/);
    await expect(edit).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("edit-task-save")).toBeInViewport();
    await expect(page.getByTestId("edit-task-modal-body")).toBeVisible();
    await edit.getByRole("button", { name: "Close" }).click();

    await page.goto("/");
    await page.locator('[data-testid^="create-menu"]').first().click();
    await page.getByTestId("create-menu-item-new-task").press("Enter");
    const created = page.locator('[data-testid^="new-issue-modal-new-"].sw-sheet--bottom');
    await expect(created).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("new-issue-launch-btn")).toBeInViewport();
    await expect(page.getByTestId("new-issue-save-btn")).toBeInViewport();
    await settled(created);
    expect(await measure(page, "smallFields(16)")).toEqual([]);
  });

  test("turning the phone keeps the Edit sheet and what was typed", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("button", { name: /Edit/ }).click();
    const edit = page.getByTestId("edit-task-modal");
    const title = edit.getByRole("textbox").first();
    await title.fill("half typed before turning");
    for (const size of [{ width: 844, height: 390 }, PHONE]) {
      await page.setViewportSize(size);
      await expect(page.locator("html")).toHaveAttribute("data-width", size.width < 600 ? "compact" : "medium");
      await expect(edit).toHaveClass(/sw-sheet--bottom/);
      await expect(title).toHaveValue("half typed before turning");
      await expect(page.getByTestId("edit-task-save")).toBeInViewport();
    }
    // a drag down on the head leaves the form alone
    const head = (await edit.getByTestId("sheet-drag-handle").boundingBox())!;
    await page.mouse.move(head.x + 60, head.y + 10);
    await page.mouse.down();
    await page.mouse.move(head.x + 60, head.y + 500, { steps: 8 });
    await page.mouse.up();
    await expect(title).toHaveValue("half typed before turning");
  });

  test("Continue pipeline is a full-height sheet", async ({ page }) => {
    await open(page);
    await page.getByTestId("create-menu-caret").click();
    await page.getByTestId("create-menu-item-continue-pipeline").press("Enter");
    const sheet = page.getByTestId("continue-pipeline-modal");
    await expect(sheet).toHaveClass(/sw-sheet--bottom/);
    await expect(sheet).toHaveAttribute("data-detent", "full");
    await expect(page.getByTestId("continue-pipeline-single-ptk-bbbb")).toBeVisible();
    await expect(page.getByTestId("continue-pipeline-launch-btn")).toBeInViewport();
  });
});

test.describe("board on a tablet", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: TABLET });

  test("keeps the three columns, with lanes that collapse and a narrow bottom gap", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("column-draft")).toBeVisible();
    await expect(page.getByTestId("column-done")).toBeAttached();
    await expectTouchClean(page);
    const gap = await page.evaluate(
      () => innerHeight - document.querySelector('[data-testid="column-draft"]')!.getBoundingClientRect().bottom,
    );
    expect(gap).toBeLessThanOrEqual(12);
    await expectLanesRemembered(page);
  });

  test("the card menu has equal 44px rows with centred labels", async ({ page }) => {
    await open(page);
    await page.getByTestId(`task-card-menu-${board!.task.taskId}`).click();
    const menu = page.getByRole("menu");
    await settled(menu);
    const rows = await menu.getByRole("menuitem").evaluateAll((items) =>
      items.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = el.getBoundingClientRect();
        const text = range.getBoundingClientRect();
        return {
          height: Math.round(box.height),
          offCentre: Math.abs(text.top + text.height / 2 - (box.top + box.height / 2)),
          top: box.top,
          bottom: box.bottom,
        };
      }),
    );
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.map((r) => r.height)).toEqual(rows.map(() => 44));
    for (const r of rows) expect(r.offCentre).toBeLessThanOrEqual(2);
    const gaps = rows.slice(1).map((r, i) => Math.round(r.top - rows[i]!.bottom));
    const ordinaryGaps = gaps.slice(0, -1);
    expect(new Set(ordinaryGaps).size, `action gaps ${ordinaryGaps.join(",")}`).toBe(1);
    const separator = menu.getByRole("separator");
    await expect(separator).toHaveCount(1);
    const destructive = menu.getByRole("menuitem").last();
    await expect(destructive).toHaveAttribute("data-testid", `task-card-delete-${board!.task.taskId}`);
    await expect(destructive).toHaveText("Delete (remove from board)");
    const line = (await separator.boundingBox())!;
    expect(line.y).toBeGreaterThanOrEqual(rows.at(-2)!.bottom);
    expect(line.y + line.height).toBeLessThanOrEqual(rows.at(-1)!.top);
    expect(gaps.at(-1)).toBeGreaterThan(ordinaryGaps[0]!);
  });

  test("a long card title is shown in full in the three columns", async ({ page, request }) => {
    const { taskId } = board!.task;
    const title = "Rewrite the onboarding checklist so that every long step name stays readable in a narrow column";
    await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { title } });
    await open(page);
    const text = page.getByTestId(`task-card-${taskId}`).locator(".task-card-title");
    await expect(text).toHaveText(title);
    expect(await text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId("column-draft")).toBeVisible();
    await expect(page.getByTestId("column-done")).toBeInViewport();
  });

  test("the Undo toast starts right of the icon rail and the focus ring in a dialog is teal", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-trigger-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).press("Enter");
    const toast = (await page.getByTestId("undo-toast").boundingBox())!;
    const rail = (await page.getByTestId("sidebar-inline").boundingBox())!;
    expect(toast.x).toBeGreaterThanOrEqual(rail.x + rail.width);
    // the card's ⋯ stays dark on its white card
    const dots = page.getByTestId(`task-card-menu-${taskId}`).locator("svg");
    expect(await dots.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(121, 113, 107)");
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByRole("menuitem", { name: "Edit task" }).click();
    const close = page.getByTestId("edit-task-modal").getByRole("button", { name: "Close" });
    await close.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(close).toHaveCSS("outline-color", "rgb(14, 122, 107)");
  });

  test("a lane can be hidden from the title bar's lane filter", async ({ page }) => {
    await open(page);
    await page.getByTestId("board-lane-filter-trigger").click();
    await page.getByTestId("board-lane-filter-item-pipelines").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByTestId("task-board-campaigns-lane")).toBeVisible();
    await expect(page.getByTestId("task-board-pipelines-lane")).toHaveCount(0);
    const strip = page.getByTestId("campaign-strip-board-demo-toggle");
    const [count, marks] = [
      (await strip.locator(".lane-strip-progress").boundingBox())!,
      (await strip.locator(".lane-strip-seg").boundingBox())!,
    ];
    expect(marks.width).toBe(40);
    expect(marks.x).toBeGreaterThan(count.x + count.width);
    // the lanes are independent choices
    await page.getByTestId("board-lane-filter-trigger").click();
    await page.getByTestId("board-lane-filter-item-campaigns").click();
    await expect(page.getByTestId("task-board-campaigns-lane")).toHaveCount(0);
    await expect(page.getByTestId("task-board-pipelines-lane")).toHaveCount(0);
  });
});

test.describe("board in a narrow mouse window", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("gets the tablet board below 1200px, as the shell does", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("campaign-strip-board-demo")).toBeVisible();
    await expect(page.getByTestId("board-lane-filter-trigger")).toBeVisible();
    await expect(page.getByTestId("column-draft")).toBeVisible();
  });
});

test.describe("board on the desktop", { tag: ["@FR-01.38"] }, () => {
  test.use({ viewport: DESKTOP });

  test("keeps the title-bar controls and offers no Undo", async ({ page }) => {
    const { taskId } = board!.task;
    await open(page);
    await expect(page.getByTestId("view-toggle-board")).toBeVisible();
    // the title bar still shows everything with labels, here and on another page
    await expect(page.locator(".page-head")).toHaveAttribute("data-fit", "0");
    await page.goto("/triage");
    await expect(page.locator(".page-head")).toHaveAttribute("data-fit", "0");
    await open(page);
    await expect(page.getByTestId("phone-board-filter")).toHaveCount(0);
    const padding = await page
      .getByTestId("column-draft")
      .evaluate((el) => getComputedStyle(el.closest(".board-end-gap")!).paddingBottom);
    expect(padding).toBe("24px");
    await page.getByTestId(`task-card-menu-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-trigger-${taskId}`).click();
    await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).press("Enter");
    await expect(page.getByTestId("column-in-progress").getByText("116-board task")).toBeVisible();
    await expect(page.getByTestId("undo-toast")).toHaveCount(0);
  });
});
