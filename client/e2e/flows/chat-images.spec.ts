/*
 * chat-images.spec.ts - a sent image after a reload (FR-01.86 unit 3a, E-1..E-3, R-7..R-10) in a real browser on the isolated
 * stack. The image comes back through GET /api/chat/:taskId/image/:name; a file that is gone shows the marker "image no longer kept".
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";

import { PNG, idle, serverBase, withChatTask } from "../helpers/chat-task";

const sentImage = (page: Page) => page.locator(".chat-thumbs-sent img");

test.describe("chat images after a reload", () => {
  // @covers FR-01.86
  test("the image is shown again after a reload; when the file is gone the message says it is no longer kept", { tag: ["@FR-01.86"] }, async ({ page, request, browser }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Image reload", true, async (taskId) => {
      let stored = "";
      page.on("response", async (res) => {
        if (res.url().includes("/paste-image") && res.ok()) stored = ((await res.json()) as { path: string }).path;
      });
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId("chat-file-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByTestId("chat-thumbs")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("chat-input").fill("hello");
      await page.getByTestId("chat-send").click();
      await expect(page.getByTestId("chat-text").first()).toContainText("Hello from the stand-in", { timeout: 20_000 });
      await idle(page);
      expect(stored).not.toBe("");

      await page.reload();
      await expect(page.getByTestId("chat-user")).toHaveCount(1, { timeout: 20_000 });
      const img = sentImage(page);
      await expect(img).toHaveCount(1);
      await expect(img).toHaveAttribute("src", new RegExp(`^/api/chat/${taskId}/image/img-\\d{13}-[0-9a-f]{8}\\.png$`));
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);

      // The image opens large, fitted to the screen, and closes again with the focus back on it.
      const opener = page.getByTestId("chat-image-open");
      await opener.click();
      const large = page.getByTestId("chat-image-large");
      await expect(large).toBeVisible();
      await expect.poll(() => large.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const box = (await large.boundingBox())!;
      const view = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(view.width);
      expect(box.y + box.height).toBeLessThanOrEqual(view.height);
      await page.getByTestId("chat-image-view").click({ position: { x: 8, y: view.height / 2 } }); // beside the image
      await expect(large).toHaveCount(0);
      await opener.click();
      await page.keyboard.press("Escape");
      await expect(large).toHaveCount(0);
      await expect(opener).toBeFocused();
      await opener.click();
      await page.getByTestId("chat-image-close").click();
      await expect(large).toHaveCount(0);

      await fs.rm(stored);
      const fresh = await browser.newContext({ ...test.info().project.use }); // the first page holds the image for an hour (Cache-Control); a new browser context does not
      try {
        const page2 = await fresh.newPage();
        await page2.goto(`${serverBase()}/tasks/${taskId}`);
        await expect(page2.getByTestId("chat-image-marker")).toContainText("image no longer kept", { timeout: 20_000 });
        await expect(sentImage(page2)).toHaveCount(0);
      } finally {
        await fresh.close();
      }
    });
  });
});
