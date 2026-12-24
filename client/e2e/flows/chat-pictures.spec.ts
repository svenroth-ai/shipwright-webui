/*
 * chat-pictures.spec.ts - the pictures Claude sends and reads, in a real browser on the isolated stack (FR-01.86). The CLI is
 * the scripted stand-in (words `sendfile`, `sendfailed`, `readshot`, `filler`): its sent files lie outside the project folder.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";

async function open(page: Page, taskId: string): Promise<void> {
  if (test.info().project.name !== "tablet-touch") await page.setViewportSize(test.info().project.name === "mobile-chromium" ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
}
const loaded = (img: Locator) => expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
const sentImage = (page: Page) => page.getByTestId("chat-sent").locator("img");
const pictureSrc = (taskId: string) => new RegExp(`^/api/chat/${taskId}/picture/[0-9a-f]{32}\\.png$`);

test.describe("pictures Claude sends and reads", () => {
  // @covers FR-01.86
  test("a sent picture shows while the next step runs, opens large and survives a reload; another file is a name line", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Sent pictures", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "sendfile");
      const img = sentImage(page);
      await expect(img).toHaveCount(1, { timeout: 20_000 });
      await expect(page.getByTestId("chat-pane")).toHaveAttribute("data-status", "running"); // the following step still runs
      await expect(img).toBeVisible();
      await expect(img).toHaveAttribute("src", pictureSrc(taskId));
      await loaded(img);
      await expect(page.getByTestId("chat-sent-name")).toHaveText("notes.txt");
      await expect(page.getByTestId("chat-sent-caption")).toHaveText("The start page");

      await page.getByTestId("chat-sent").getByTestId("chat-image-open").click();
      const large = page.getByTestId("chat-image-large");
      await expect(large).toBeVisible();
      await loaded(large);
      await page.getByTestId("chat-image-close").click();
      await expect(large).toHaveCount(0);

      await idle(page);
      await expect(img).toBeVisible();
      await page.reload();
      await expect(sentImage(page)).toHaveCount(1, { timeout: 20_000 });
      await loaded(sentImage(page));
      await expect(page.getByTestId("chat-sent-name")).toHaveText("notes.txt");
    });
  });

  // @covers FR-01.86
  test("a returned picture shows in its step's detail; a refused send shows no picture", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Returned pictures", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "readshot");
      await expect(page.getByTestId("chat-text").last()).toContainText("I looked at the screenshot.", { timeout: 20_000 });
      await idle(page);
      await page.getByTestId("chat-activity").first().locator(".chat-act-line").click();
      await page.getByTestId("chat-step").first().locator(".chat-step-btn").click();
      const img = page.getByTestId("chat-result-pictures").locator("img");
      await expect(img).toHaveAttribute("src", pictureSrc(taskId), { timeout: 15_000 });
      await img.scrollIntoViewIfNeeded();
      await loaded(img);

      await say(page, "sendfailed");
      await expect(page.getByTestId("chat-text").last()).toContainText("Sending was refused.", { timeout: 20_000 });
      await idle(page);
      await expect(page.getByTestId("chat-sent")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a picture far above the view is not asked for when the conversation opens", { tag: ["@FR-01.86"] }, async ({ page, request, browser }) => {
    test.setTimeout(150_000);
    await withChatTask(request, "Far pictures", true, async (taskId) => {
      await open(page, taskId);
      for (const [word, last] of [["filler", "Paragraph 200"], ["sendfile", "Sent you the picture."], ["filler", "Paragraph 200"]] as const) {
        const before = await page.getByTestId("chat-text").count();
        await say(page, word);
        await expect(page.getByTestId("chat-text")).toHaveCount(before + 1, { timeout: 30_000 });
        await expect(page.getByTestId("chat-text").last()).toContainText(last, { timeout: 30_000 });
        await idle(page);
      }
      const fresh = await browser.newContext({ ...test.info().project.use }); // no cached picture
      try {
        const second = await fresh.newPage();
        let asked = 0;
        second.on("request", (r) => { if (r.url().includes("/picture/")) asked += 1; });
        await open(second, taskId);
        await expect(second.getByTestId("chat-sent")).toHaveCount(1, { timeout: 20_000 });
        await expect.poll(() => second.getByTestId("chat-feed").evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 64)).toBe(true);
        await second.waitForLoadState("networkidle");
        expect(asked).toBe(0);
        await sentImage(second).scrollIntoViewIfNeeded(); // and it is asked for once it comes near
        await loaded(sentImage(second));
        expect(asked).toBe(1);
      } finally {
        await fresh.close();
      }
    });
  });
});
