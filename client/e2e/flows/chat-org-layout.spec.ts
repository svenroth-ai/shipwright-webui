import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { guardedLeadsRoot, removeLeadsPath } from "../helpers/leads-home-guard";
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from "../helpers/leadwright-state";

const root = guardedLeadsRoot();
const at = "2026-12-28T08:00:00Z";
const conversations = [
  { conversationId: "114560b1-32ab-4281-a921-123456789abc", assistantId: "design", title: "Accessibility review", revision: 1, archived: false, updatedAt: at, status: "idle" },
  { conversationId: "214560b1-32ab-4281-a921-123456789abc", assistantId: "marketing", title: "Campaign outline", revision: 1, archived: false, updatedAt: at, status: "idle" },
];

test.beforeEach(() => {
  removeLeadsPath(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({
    design: { name: "UI-UX-Designer", stage: "watches" },
    marketing: { name: "Marketing Lead", stage: "watches" },
    content: { name: "Content Creator with an exceptionally descriptive name", stage: "watches", reports_to: "marketing" },
  }));
});
test.afterEach(() => removeLeadsPath(root));

for (const [width, height] of [[390, 844], [820, 1180], [1280, 882], [1440, 900]]) {
  test.describe(`viewport ${width}`, () => {
    test.use({ hasTouch: width < 1440 });
    test(`chat and chart fit at ${width}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.route("**/api/org/assistant-chats", route => {
        const body = route.request().postDataJSON();
        const query = String(body.query ?? "").toLowerCase();
        return route.fulfill({ json: { conversations: conversations.filter(item => item.title.toLowerCase().includes(query)), contexts: [] } });
      });
      await page.route("**/api/org/skill-creator", route => route.fulfill({ json: { drafts: [] } }));
      await page.goto("/chat");
      await page.evaluate(() => document.documentElement.style.setProperty("--safe-b", "22px"));
      await expect(page.getByRole("button", { name: /Accessibility review/ })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("initial.png") });
      const search = page.getByRole("textbox", { name: "Search chats" });
      const toggle = page.getByRole("button", { name: "Search chats", exact: true });
      if (width < 768) {
        await expect(search).toBeHidden();
        await toggle.click();
        await expect(search).toBeFocused();
      } else {
        await expect(search).toBeVisible();
      }
      expect((await search.boundingBox())!.height).toBeLessThanOrEqual(48);
      expect((await page.locator(".assistant-chat-search").boundingBox())!.height).toBeLessThanOrEqual(48);
      await search.fill("Accessibility");
      await expect(page.getByRole("button", { name: /Campaign outline/ })).toBeHidden();
      expect((await page.locator(".assistant-chat-search").boundingBox())!.height).toBeLessThanOrEqual(48);
      await page.screenshot({ path: testInfo.outputPath("search.png") });
      await page.getByRole("button", {name:"Clear search"}).click();
      await expect(search).toHaveValue("");
      await expect(page.getByRole("button", {name:/Campaign outline/})).toBeVisible();
      if (width < 768) {
        await search.press("Escape");
        await expect(search).toBeHidden();
        await expect(toggle).toBeFocused();
      } else {
        await search.press("Escape");
        await expect(search).toBeFocused();
      }
      if (width >= 768) {
        for (const pane of [".assistant-chat-list", ".assistant-chat-main"]) {
          const bounds = await page.locator(pane).boundingBox();
          expect(bounds!.y + bounds!.height).toBeCloseTo(height, 0);
          expect(await page.locator(pane).evaluate(el => parseFloat(getComputedStyle(el).paddingBottom))).toBeGreaterThanOrEqual(22);
        }
      }
      await page.screenshot({ path: testInfo.outputPath("chat.png") });
      if (width === 1280) {
        await page.setViewportSize({ width: 882, height: 1280 });
        const pane = page.locator(".assistant-chat-main");
        await expect.poll(async () => {
          const bounds = await pane.boundingBox();
          return Math.round(bounds!.y + bounds!.height);
        }).toBe(1280);
        await page.screenshot({ path: testInfo.outputPath("chat-rotated.png") });
        await page.setViewportSize({ width, height });
      }
      await page.goto("/org");
      await page.evaluate(() => document.documentElement.style.setProperty("--safe-b", "22px"));
      await expect(page.getByTestId("org-chart-node")).toHaveCount(3);
      for (const [id, word] of [["marketing", "Marketing"], ["design", "Designer"]]) {
        const label = page.locator(`[data-assistant="${id}"] .ax-node-h b`);
        const lines = await label.evaluate((el, word) => {
          const text = el.firstChild!;
          const start = text.textContent!.indexOf(word);
          const range = document.createRange();
          range.setStart(text, start);
          range.setEnd(text, start + word.length);
          return range.getClientRects().length;
        }, word);
        expect(lines).toBe(1);
      }
      await page.screenshot({ path: testInfo.outputPath("org.png") });
    });
  });
}
