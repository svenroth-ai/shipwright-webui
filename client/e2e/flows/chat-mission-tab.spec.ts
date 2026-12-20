/*
 * chat-mission-tab.spec.ts - the chat in the Mission tab's middle column, in a real browser on the isolated
 * production stack (FR-01.86, unit 3c: AC-1..AC-8, R-5, R-10, R-13). The CLI is the scripted stand-in.
 * One chat instance moves between the two tabs: one text area, one chat socket (tracked from page load).
 */
import { test, expect } from "@playwright/test";

import { PNG, atEnd, idle, openTracked, say, serverBase, setView, showFiles, showMission, withChatTask } from "../helpers/chat-task";

const phone = () => test.info().project.name === "mobile-chromium";
const url = (taskId: string, query = "") => `${serverBase()}/tasks/${taskId}${query}`;

test.describe("chat in the Mission tab (desktop)", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(phone(), "the phone project has its own test below");
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // @covers FR-01.86
  test("the Mission middle shows the one chat; draft, attachment and socket survive ten switches (AC-1, AC-2, AC-5)", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat in Mission", true, async (taskId) => {
      const sockets = await openTracked(page, url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId("chat-input").fill("half a thought");
      await page.getByTestId("chat-file-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByTestId("chat-thumbs")).toBeVisible({ timeout: 15_000 });

      await showMission(page);
      const place = page.getByTestId("mission-chat-place");
      await expect(place.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("mission-activity-feed")).toHaveCount(0);
      await expect(page.getByTestId("chat-input")).toHaveValue("half a thought");
      await expect(page.getByTestId("chat-thumbs")).toBeVisible();
      await expect(page.getByTestId("chat-user")).toHaveCount(0); // nothing was sent
      const [left, mid, right] = await Promise.all([page.locator(".mc-body .record").boundingBox(), place.boundingBox(), page.locator(".mc-body .mc-side").boundingBox()]);
      expect(left && mid && right && left.x + left.width <= mid.x + 1 && mid.x + mid.width <= right.x + 1).toBe(true); // between the overview and the info panel
      expect(mid!.width).toBeGreaterThanOrEqual(360);

      for (let i = 0; i < 5; i += 1) {
        await showFiles(page);
        await expect(page.getByTestId("task-detail-chat-home").getByTestId("chat-pane")).toBeVisible();
        await expect(page.locator("textarea")).toHaveCount(1);
        await expect(page.getByTestId("chat-input")).toHaveValue("half a thought");
        await showMission(page);
        await expect(place.getByTestId("chat-pane")).toBeVisible();
        await expect(page.locator("textarea")).toHaveCount(1);
        await expect(page.getByTestId("chat-thumbs")).toBeVisible();
      }
      expect(sockets.opened()).toBe(1);
      expect(sockets.open()).toBe(1);
    });
  });

  // @covers FR-01.86
  test("a permission card, a question card and a streaming answer carry across tabs and resolve once (AC-4, R-13)", async ({ page, request }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Chat cards across tabs", true, async (taskId) => {
      const sockets = await openTracked(page, url(taskId));
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      const place = page.getByTestId("mission-chat-place");

      await say(page, "write");
      await expect(page.getByTestId("chat-permission-card")).toBeVisible({ timeout: 20_000 });
      await showMission(page);
      await expect(place.getByTestId("chat-permission-card")).toHaveCount(1);
      await place.getByTestId("chat-permission-allow").click();
      await expect(page.getByTestId("chat-permission-card")).toHaveCount(0);
      await expect(page.getByTestId("chat-text").filter({ hasText: "written" })).toHaveCount(1, { timeout: 20_000 });
      await idle(page);

      await say(page, "ask");
      await expect(place.getByTestId("chat-question-card")).toBeVisible({ timeout: 20_000 });
      await showFiles(page);
      await expect(page.getByTestId("chat-question-card")).toHaveCount(1);
      await page.getByTestId("chat-question-card").getByText("Green").click();
      await page.getByTestId("chat-question-send").click();
      await expect(page.getByTestId("chat-text").filter({ hasText: "you chose" })).toHaveCount(1, { timeout: 20_000 });
      await showMission(page);
      await expect(page.getByTestId("chat-text").filter({ hasText: "you chose" })).toHaveCount(1);
      await expect(page.getByTestId("chat-question-card")).toHaveCount(0);
      await idle(page);

      // a long answer streams while the tab changes, in both directions; the end stays pinned
      await say(page, "long");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await showFiles(page);
      await idle(page);
      await expect(page.getByTestId("chat-text").last()).toContainText("399", { timeout: 30_000 });
      await expect.poll(() => atEnd(page)).toBe(true);
      await showMission(page);
      await expect.poll(() => atEnd(page)).toBe(true);
      await say(page, "long");
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running", { timeout: 20_000 });
      await showFiles(page);
      await idle(page);
      await expect.poll(() => atEnd(page)).toBe(true);
      await expect(page.getByTestId("chat-user")).toHaveCount(4);
      await expect(page.locator("textarea")).toHaveCount(1);
      expect(sockets.opened()).toBe(1);
      expect(sockets.open()).toBe(1);
    });
  });

  // @covers FR-01.86
  test("a design gate keeps its card in the Mission middle and the chat stays in the other tab (AC-6, R-11)", async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Chat design gate", true, async (taskId) => {
      await page.route("**/api/external/projects/*/design-gate", async (route) => {
        await new Promise((r) => setTimeout(r, 1500)); // the answer is still loading while the Mission tab is already open
        await route.fulfill({ json: { active: true, phaseTaskId: "ph-1", phase: "design" } });
      });
      await page.goto(url(taskId, "?pane=mission"));
      await expect(page.getByTestId("mission-activity-feed")).toBeVisible({ timeout: 15_000 }); // loading: the feed, never the chat
      await expect(page.getByTestId("mission-chat-place")).toHaveCount(0);
      await expect(page.getByTestId("operation-card")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("mission-activity-feed")).toHaveCount(0);
      await expect(page.getByTestId("mission-chat-place")).toHaveCount(0);
      await showFiles(page);
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.locator("textarea")).toHaveCount(1);
    });
  });

  // @covers FR-01.86
  test("a task shown as a terminal: the Mission tab keeps the activity feed and no chat element exists (AC-8, R-12)", async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Terminal view guard", true, async (taskId) => {
      await setView(request, "terminal");
      await page.goto(url(taskId));
      await expect(page.getByTestId("task-detail-terminal")).toBeAttached({ timeout: 15_000 });
      await showMission(page);
      await expect(page.getByTestId("mission-activity-feed")).toBeVisible();
      for (const tab of ["mission", "files"] as const) {
        if (tab === "files") await showFiles(page);
        const found = await page.locator('[data-testid^="chat-"], [data-testid="mission-chat-place"], [data-testid="task-detail-chat-home"], [data-chat-slot], textarea:not(.xterm-helper-textarea)').evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 120)));
        expect(found).toEqual([]);
      }
    });
  });

  // @covers FR-01.86
  test("a deep link to the Mission tab shows the chat without a pass through the other tab (R-13)", async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Chat deep link", true, async (taskId) => {
      await page.addInitScript(() => {
        (window as unknown as { __flash: boolean }).__flash = false;
        const tick = () => {
          const pane = document.querySelector('[data-testid="chat-pane"]');
          if (pane && pane.getClientRects().length > 0 && pane.closest('[data-testid="task-detail-chat-home"]')) (window as unknown as { __flash: boolean }).__flash = true;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.goto(url(taskId, "?pane=mission"));
      await expect(page.getByTestId("mission-chat-place").getByTestId("chat-pane")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      expect(await page.evaluate(() => (window as unknown as { __flash: boolean }).__flash)).toBe(false);
      await expect(page.locator("textarea")).toHaveCount(1);
    });
  });

  // @covers FR-01.86
  test("leaving the chat from the Mission tab lands on the terminal (R-10)", async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Chat leave from Mission", false, async (taskId) => {
      await page.goto(url(taskId, "?pane=mission"));
      const place = page.getByTestId("mission-chat-place");
      await expect(place.getByTestId("chat-refusal")).toContainText("trust", { timeout: 15_000 });
      await place.getByTestId("chat-open-terminal").click();
      await expect(page.getByTestId("task-detail-terminal")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("mission-chat-place")).toHaveCount(0);
      await expect(page.getByTestId("mission-tab-files")).toHaveAttribute("aria-checked", "true");
    });
  });
});

test.describe("chat in the Mission tab (phone)", () => {
  // @covers FR-01.86
  test("the phone's Mission tab keeps the summary and the activity; the Chat tab shows the chat (AC-7)", async ({ page, request }) => {
    test.skip(!phone(), "desktop project");
    test.setTimeout(90_000);
    await withChatTask(request, "Chat phone mission", true, async (taskId) => {
      await page.goto(url(taskId));
      await expect(page.getByTestId("chat-pane")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("mission-tab-mission").click();
      await expect(page.getByTestId("mission-activity-feed")).toBeVisible();
      await expect(page.getByTestId("mission-chat-place")).toHaveCount(0);
      await expect(page.getByTestId("chat-pane")).toBeHidden();
      await expect(page.locator("textarea")).toHaveCount(1);
      await page.getByTestId("pane-tab-terminal").click();
      await expect(page.getByTestId("chat-pane")).toBeVisible();
      await expect(page.getByTestId("mission-activity-feed")).toBeHidden();
    });
  });
});
