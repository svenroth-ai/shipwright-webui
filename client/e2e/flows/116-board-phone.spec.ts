import { expect, type Page } from "@playwright/test";

import { expectLanesRemembered, expectTouchClean, open, PHONE, settled, test } from "../helpers/board-device-fixture";
import { apiUrl } from "../helpers/env";
import { seedCampaigns } from "../helpers/campaign-fixture";
import { PIPELINE_RUN_ID as RUN_ID } from "../helpers/pipeline-fixture";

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

const column = (page: Page, name: RegExp) => page.getByTestId("phone-board-columns").getByRole("radio", { name });

test.describe("board on a phone", { tag: ["@FR-01.38"] }, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test("shows one column; the switch and a swipe change it", async ({ page, board }) => {
    await open(page);
    const pane = page.getByTestId("phone-board-pane");
    await expect(pane).toHaveAttribute("data-board-column", "backlog");
    await expect(pane.getByText("116-board task")).toBeVisible();
    const seg = (await page.getByTestId("phone-board-columns").boundingBox())!;
    const card = (await page.getByTestId(`task-card-${board.task.taskId}`).boundingBox())!;
    expect(Math.round(card.y - (seg.y + seg.height))).toBe(20);
    await swipe(page, "phone-board-pane", -200);
    await expect(pane).toHaveAttribute("data-board-column", "in_progress");
    await expect(column(page, /In progress/)).toHaveAttribute("aria-checked", "true");
    await swipe(page, "phone-board-pane", 200);
    await expect(column(page, /Backlog/)).toHaveAttribute("aria-checked", "true");
    await column(page, /Done/).click();
    await expect(pane).toHaveAttribute("data-board-column", "done");
  });

  test("a card moved from its menu can be put back with Undo", async ({ page, request, board }) => {
    const { taskId } = board.task;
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

  test("the list view groups rows by column with the card's state and Launch button", async ({ page, board }) => {
    await open(page);
    await page.getByTestId("phone-board-filter").click();
    await page.getByTestId("filter-sheet-view").getByRole("radio", { name: "List" }).click();
    await expect(page.getByTestId("filter-sheet-sort-updated-desc")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("filter-sheet-done").click();
    const { taskId } = board.task;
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

  test("the status icon sits on the title's first line and the switch shows which column is on", async ({ page, request, board }) => {
    const { taskId } = board.task;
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

  test("a lane of closed strips that is cut fades at its edge", async ({ page, board }) => {
    seedCampaigns(board.project.path, Array.from({ length: 12 }, (_, i) => ({ slug: `many-${i}`, status: "active" as const, total: 2, done: 0 })));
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

  test("a card keeps plain tags and a small Launch button with a large hit area", async ({ page, request, board }) => {
    const { taskId } = board.task;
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

});
