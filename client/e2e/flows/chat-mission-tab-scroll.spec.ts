/*
 * chat-mission-tab-scroll.spec.ts - the reading position of the one chat across its two places (FR-01.86,
 * unit 3c: AC-3, R-6, R-13), on desktop and on a tablet-wide window, with the two columns at different widths.
 * jsdom has no layout, so the proof is here, in a real browser, against the scripted stand-in CLI.
 */
import { test, expect, type Page } from "@playwright/test";

import { atEnd, idle, openTracked, say, serverBase, showFiles, showMission, withChatTask } from "../helpers/chat-task";

const TURNS = 6;
const ANCHOR = 2; // the third user message is the one the reader stops at

async function longConversation(page: Page) {
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  for (let i = 0; i < TURNS; i += 1) {
    await say(page, "code");
    await expect(page.getByTestId("chat-user")).toHaveCount(i + 1);
    await idle(page);
  }
  const room = await page.getByTestId("chat-feed").evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(room).toBeGreaterThan(300);
}
/** Puts the anchor message `from` px under the top edge of the feed. */
const readAt = (page: Page, from: number) => page.getByTestId("chat-feed").evaluate((el, [index, gap]) => {
  const bubble = el.querySelectorAll('[data-testid="chat-user"]')[index as number];
  el.scrollTop += bubble.getBoundingClientRect().top - el.getBoundingClientRect().top - (gap as number);
}, [ANCHOR, from]);
const anchorOffset = (page: Page) => page.getByTestId("chat-feed").evaluate((el, index) => {
  const bubble = el.querySelectorAll('[data-testid="chat-user"]')[index];
  return Math.round(bubble.getBoundingClientRect().top - el.getBoundingClientRect().top);
}, ANCHOR);
const paneWidth = async (page: Page) => Math.round((await page.getByTestId("chat-pane").boundingBox())!.width);

test.describe("chat reading position across tabs", () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name === "mobile-chromium", "the phone's Mission tab has no chat");
  });

  for (const variant of ["moveBefore", "appendChild"] as const) {
  // @covers FR-01.86
  test(`desktop (${variant}): the message in view stays in view in both directions, and the end stays the end (AC-3)`, async ({ page, request }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 700 });
    // Browsers without Element.moveBefore take the plain move, which resets the scroll offset of the moved scroller (R-4).
    if (variant === "appendChild") await page.addInitScript(() => { delete (Element.prototype as { moveBefore?: unknown }).moveBefore; });
    // The Mission middle and the centre card share one column layout by default; a wider file column makes them differ.
    await page.addInitScript(() => localStorage.setItem("webui.taskDetail.leftWidth", "440"));
    await withChatTask(request, "Chat scroll desktop", true, async (taskId) => {
      const sockets = await openTracked(page, `${serverBase()}/tasks/${taskId}`);
      await longConversation(page);
      const homeWidth = await paneWidth(page);
      await readAt(page, 120);
      await expect.poll(() => anchorOffset(page)).toBeGreaterThan(100);
      const before = await anchorOffset(page);

      await showMission(page);
      await expect(page.getByTestId("mission-chat-place").getByTestId("chat-pane")).toBeVisible();
      expect(Math.abs((await paneWidth(page)) - homeWidth)).toBeGreaterThan(20); // a different column width: wrapping changes, the message must not move
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - before), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      await readAt(page, 60);
      const inMission = await anchorOffset(page);

      await showFiles(page);
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - inMission), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      await expect(page.getByTestId("chat-jump")).toBeVisible(); // not at the end: the jump button is still offered
      await readAt(page, 200); // moving on after coming back, with nothing streaming: this scroll must be recorded too
      await expect.poll(() => anchorOffset(page)).toBeGreaterThan(180);
      const movedOn = await anchorOffset(page);
      await showMission(page);
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - movedOn), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      await showFiles(page);

      await page.getByTestId("chat-feed").evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await expect.poll(() => atEnd(page)).toBe(true);
      await showMission(page);
      await expect.poll(() => atEnd(page)).toBe(true);
      await showFiles(page);
      await expect.poll(() => atEnd(page)).toBe(true);
      expect(sockets.opened()).toBe(1);
      expect(sockets.open()).toBe(1);
      expect(await page.evaluate(() => "moveBefore" in Element.prototype)).toBe(variant === "moveBefore");
    });
  });
  }

  // @covers FR-01.86
  test("tablet width: the position survives the Overview, Activity and Info cycle of the compact Mission tab (R-13)", async ({ page, request }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 900, height: 700 });
    await withChatTask(request, "Chat scroll tablet", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await longConversation(page);
      await readAt(page, 120);
      await expect.poll(() => anchorOffset(page)).toBeGreaterThan(100);
      const before = await anchorOffset(page);
      await showMission(page);
      await expect(page.getByTestId("chat-pane")).toBeHidden(); // Overview is in front: the chat is mounted, not shown
      await page.getByTestId("mission-compact-tab-activity").click();
      await expect(page.getByTestId("mission-chat-place").getByTestId("chat-pane")).toBeVisible();
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - before), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      for (const hop of ["info", "overview", "info", "activity"] as const) {
        await page.getByTestId(`mission-compact-tab-${hop}`).click();
      }
      await expect(page.getByTestId("mission-chat-place").getByTestId("chat-pane")).toBeVisible();
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - before), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      await showFiles(page);
      await expect(page.getByTestId("task-detail-chat-home").getByTestId("chat-pane")).toBeVisible();
      await expect.poll(async () => Math.abs((await anchorOffset(page)) - before), { timeout: 5_000 }).toBeLessThanOrEqual(4);
      await expect(page.locator("textarea")).toHaveCount(1);
    });
  });
});
