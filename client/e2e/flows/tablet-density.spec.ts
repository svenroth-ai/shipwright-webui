/*
 * tablet-density.spec.ts - on a touch tablet a control is DRAWN at its mouse size and keeps an invisible
 * touch area of at least 44px (FR-01.38; chat: FR-01.86). Runs on the tablet-touch project (820px, coarse
 * pointer). Real taps are in tablet-density-hits.spec.ts.
 * The phone block proves at 390px that the phone keeps its sizes; the only differences allowed there are the
 * all-width chat changes (Send/Stop end the box's bottom row; smaller controls in that row).
 */
import { test, expect, type Locator } from "@playwright/test";

import { idle, say, setView, withChatTask } from "../helpers/chat-task";
import { expectActionsInBar } from "../helpers/chat-composer";
import { mockInbox } from "../helpers/inbox-fixture";
import { drawn, IPAD_UA, openChat, TABLET, visible, withBoard, withTaskFiles } from "../helpers/tablet-density";
import { expectReach, touchOf } from "../helpers/touch-area";

test.describe("title bar, pills and switches", () => {
  // @covers FR-01.38
  test("title bar tools are 36px drawn, pills 32px at 13px, each with a 44px touch area", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withBoard(page, request, async () => {
    await page.setViewportSize(TABLET);
    await page.goto("/");
    for (const id of ["project-filter-dropdown", "create-menu-primary", "create-menu-caret", "board-search-input-toggle", "plain-claude-button"]) {
      await drawn(visible(page, id), `board ${id}`, 36);
    }
    await drawn(page.locator(".tablet-board-filter"), "board view and filters", 36);
    await page.goto("/triage");
    for (const id of ["triage-view-button", "triage-legend-button", "triage-search-toggle"]) await drawn(visible(page, id), id, 36);
    for (const id of ["open", "attn", "prog", "parked"]) await drawn(visible(page, `triage-tile-${id}`), `triage pill ${id}`, 32, "13px");
    for (const width of [1180, 820]) {
      await page.setViewportSize({ width, height: width === 820 ? 1180 : 820 });
      await page.goto("/projects");
      await drawn(visible(page, "density-toggle"), `projects density ${width}`, 36);
      await drawn(visible(page, "projects-create-button"), `projects create ${width}`, 36);
    }
    });
  });

  // @covers FR-01.38
  test("the Inbox pills are 32px at 13px, and wrapped rows do not send a tap to the wrong pill", { tag: ["@FR-01.38"] }, async ({ page }) => {
    await mockInbox(page);
    await page.setViewportSize(TABLET);
    await page.goto("/inbox");
    await expect(page.getByTestId("inbox-card-q-a")).toBeVisible();
    const pills = page.locator(".toggle-pill:visible");
    expect(await pills.count()).toBeGreaterThan(2);
    await drawn(page.getByTestId("inbox-new-reminder"), "new reminder", 36);
    for (const pill of await pills.all()) await drawn(pill, `inbox pill ${await pill.textContent()}`, 32, "13px");
    await page.addStyleTag({ content: ".toggle-pills { max-width: 220px; }" });
    const tops = await pills.evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    expect(tops, "the pills wrap").toBeGreaterThan(1);
    for (const pill of await pills.all()) await expectReach(pill, `wrapped pill ${await pill.textContent()}`);
  });

  // @covers FR-01.38
  test("switches are 36 by 22 and segments 32px, each with a 44px touch area", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    await setView(request, "chat");
    try {
      await page.setViewportSize(TABLET);
      await page.goto("/settings/claude");
      const sw = page.getByTestId("settings-chat-remote-switch");
      await drawn(sw, "settings switch", 22);
      expect((await touchOf(sw)).w).toBeCloseTo(36, 0);
      await page.goto("/settings/terminal");
      await drawn(page.getByTestId("settings-task-view-chat"), "settings segment", 32, "13px");
    } finally {
      await setView(request, "terminal");
    }
  });
});

test.describe("task page", () => {
  // @covers FR-01.38
  test("header chips and tabs are drawn small; file rows are 32px and are their own touch area", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    // Leadwright answers with one assistant, so the Watched by pill is shown beside the Shiplog link.
    await page.route("**/api/org/tasks/*/watch", (route) => route.fulfill({ json: { taskId: "t", assistantId: null, assistantName: null, stage: null, at: null, candidates: [{ id: "writer", name: "Content writer", stage: "acts", status: "active" }] } }));
    await withTaskFiles(page, request, "Density tabs", async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      await expect(page.getByTestId("project-chip-trigger"), "no project pill in the tablet header").toHaveCount(0);
      await drawn(visible(page, "mission-open-ships-log-header"), "shiplog", 32);
      await drawn(visible(page, "task-detail-menu-trigger"), "task menu", 32);
      for (const id of ["mission-tab-mission", "pane-tab-terminal", "pane-tab-left", "pane-tab-info"]) await drawn(visible(page, id), id, 32, "13px");
      await page.getByTestId("pane-tab-info").click();
      await drawn(visible(page, "task-watch-chip"), "watched by in the Info tab", 32);
      await page.getByTestId("pane-tab-left").click();
      const rows = page.locator(".ft-node:visible");
      await expect(rows.first()).toBeVisible();
      for (const row of await rows.all()) {
        const t = await touchOf(row);
        expect(t.h).toBeCloseTo(32, 0);
        expect(t.areaH, "the row is the touch area").toBeCloseTo(32, 0);
        await expect(row).toBeVisible();
      }
      expect((await touchOf(visible(page, "folder-tree-more-README.md"))).areaH).toBeCloseTo(32, 0);
      await drawn(visible(page, "folder-tree-show-ignored-toggle"), "show ignored switch", 22);

      await page.setViewportSize({ width: 1180, height: 820 });
      await expect(page.locator(".mc-side:visible").first()).toBeVisible();
      // the column layout settles a moment after the resize
      await expect(async () => {
        for (const id of ["mission-tab-mission", "mission-tab-files", "ft-side-seg-info", "ft-side-seg-viewer"]) await drawn(visible(page, id), `columns ${id}`, 32);
        await drawn(visible(page, "mission-open-ships-log"), "columns shiplog", 32);
        await drawn(visible(page, "task-watch-chip"), "columns watched by", 32);
        await expect(page.getByTestId("project-chip-trigger"), "no project pill in the tab row").toHaveCount(0);
      }).toPass({ timeout: 15_000 });
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByTestId("task-detail-menu-move-project").click();
      await expect(page.getByTestId("project-chip-popover"), "the task menu still moves a task in the wide layout").toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("project-chip-popover")).toHaveCount(0);
    });
  });

  // @covers FR-01.38
  test("output rows are 32px; an artifact row is at least 44px, its own touch target, and shows its accent bar when selected", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withTaskFiles(page, request, "Density rows", async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      await page.getByTestId("pane-tab-info").click();
      const outputs = page.locator('[data-testid="env-output"]:visible');
      await expect(outputs).toHaveCount(2);
      for (const row of await outputs.all()) expect((await touchOf(row)).h).toBeCloseTo(32, 0);
      const artifact = visible(page, "record-node-spec");
      const t = await touchOf(artifact);
      expect(t.h).toBeGreaterThanOrEqual(43.5);
      expect(t.areaH, "the row is the touch area").toBeCloseTo(t.h, 0);
      await expectReach(artifact, "artifact row");
      // this run has written no document, so no row can be clicked into the selected state: set the class the app sets
      await artifact.evaluate((el) => el.classList.add("active"));
      expect(await artifact.evaluate((el) => {
        const bar = getComputedStyle(el, "::before");
        return [bar.content, bar.width];
      }), "accent bar").toEqual(['""', "2px"]);
    });
  });
});

test.describe("chat", () => {
  // @covers FR-01.86
  test("the message field is 16px, send and stop end the bottom row of the message box", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Density chat", true, async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      const field = page.getByTestId("chat-input");
      expect(await field.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
      await say(page, "hello");
      await idle(page);
      await expectActionsInBar(page, "chat-send");
      await field.fill("one\ntwo\nthree\nfour");
      expect((await field.boundingBox())!.height, "the field grew").toBeGreaterThan(60);
      await expectActionsInBar(page, "chat-send");
      await say(page, "long");
      await expectActionsInBar(page, "chat-stop");
      await page.getByTestId("chat-stop").click();
      await idle(page);
    });
  });

  // @covers FR-01.86
  test("the Remote Control line is 12px and Connect now keeps a 44px touch area", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Density connect", true, async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      await say(page, "hello");
      await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await idle(page);
      await page.getByTestId("task-detail-menu-trigger").click();
      await page.getByText("Stop chat session").click();
      await expect(page.getByTestId("chat-ended")).toContainText(/stopped/i, { timeout: 20_000 });
      await expect(page.getByTestId("chat-ended")).toHaveCount(0, { timeout: 20_000 });
      try {
        expect((await request.put("/api/settings", { data: { chatRemoteControl: true } })).ok()).toBe(true);
        await page.reload();
        await page.getByTestId("pane-tab-info").click();
        const note = visible(page, "env-rc-note");
        await expect(note).toContainText("Connects with your next message", { timeout: 20_000 });
        expect(await note.evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");
        const connect = visible(page, "env-rc-connect");
        const t = await touchOf(connect);
        expect(t.font).toBe("12px");
        expect(t.areaH).toBeGreaterThanOrEqual(43.5);
        await expectReach(connect, "Connect now");
        await expectReach(visible(page, "env-rc-switch"), "the switch above it");
        const knob = await visible(page, "env-rc-switch").evaluate((el) => {
          (el as HTMLInputElement).checked = false;
          return getComputedStyle(el, "::before").transform;
        });
        expect(knob, "the off knob sits on its track").toBe("none");
      } finally {
        await request.put("/api/settings", { data: { chatRemoteControl: false } });
      }
    });
  });
});

test.describe("iPad", () => {
  test.use({ userAgent: IPAD_UA });
  // @covers FR-01.86
  test("the message field preserves the viewport zoom settings while focused", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Density zoom", true, async (taskId) => {
      await page.setViewportSize(TABLET);
      await openChat(page, taskId);
      const meta = page.locator('meta[name="viewport"]');
      const original = await meta.getAttribute("content");
      expect(original).not.toContain("maximum-scale");
      await page.getByTestId("chat-input").focus();
      await expect(meta).toHaveAttribute("content", original!);
      await page.getByTestId("chat-input").blur();
      await expect(meta).toHaveAttribute("content", original!);
    });
  });
});

test.describe("other platforms", () => {
  // @covers FR-01.86
  test("an Android tablet keeps the viewport meta unchanged", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Density android", true, async (taskId) => {
      await openChat(page, taskId);
      await page.getByTestId("chat-input").focus();
      await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute("content", /maximum-scale/);
    });
  });
});

/* The sizes a phone had before this change, measured on the base (390 by 844). */
test.describe("phone, 390px, unchanged", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const sized = async (locator: Locator, height: number, font?: string) => {
    await expect(locator).toBeVisible();
    const t = await touchOf(locator);
    expect(Math.abs(t.h - height), `drawn ${t.h}, before ${height}`).toBeLessThanOrEqual(1);
    if (font) expect(t.font).toBe(font);
  };

  // @covers FR-01.38
  test("the Board keeps its sizes", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    await withBoard(page, request, async () => {
    await page.goto("/");
    await sized(visible(page, "project-filter-dropdown"), 44, "22px");
    await sized(visible(page, "board-search-input-toggle"), 44);
    await sized(page.locator(".page-head .btn-primary--icon-only:visible").first(), 44);
    await sized(visible(page, "phone-board-filter"), 44);
    await sized(page.locator(".sw-seg-item:visible").first(), 44, "16px");
    });
  });

  // @covers FR-01.38
  test("a task page keeps its sizes", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withTaskFiles(page, request, "Density phone", async (taskId) => {
      await openChat(page, taskId);
      await sized(visible(page, "task-detail-back"), 44);
      for (const id of ["mission-tab-mission", "pane-tab-terminal", "pane-tab-info"]) await sized(visible(page, id), 44, "16px");
      expect(await page.getByTestId("chat-input").evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
      await page.getByTestId("pane-tab-left").click();
      await sized(page.locator(".ft-node:visible").first(), 44, "13px");
      await sized(visible(page, "folder-tree-show-ignored-toggle"), 31);
      await page.getByTestId("pane-tab-info").click();
      await sized(visible(page, "record-node-spec"), 44);
      await sized(visible(page, "env-output"), 44);
    });
  });
});
