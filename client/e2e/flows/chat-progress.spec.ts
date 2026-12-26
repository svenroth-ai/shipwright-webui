/*
 * chat-progress.spec.ts — the status line, the compaction text, the model menu and the composer without a microphone
 * (FR-01.86, unit 2) in a real browser on the isolated production stack. The CLI is the scripted stand-in fake-claude.mjs
 * (prompts `step` and `autocompact`; the title "[slow-compact]" makes `/compact` visible for a moment).
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, openTracked, say, serverBase, withChatTask } from "../helpers/chat-task";

const phone = (): boolean => test.info().project.name === "mobile-chromium";
const open = async (page: Page, taskId: string) => {
  await page.setViewportSize(phone() ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await openTracked(page, `${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
};
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("chat progress", () => {
  // @covers FR-01.86
  test("one status line names the tool being run with a time, is replaced by the next step, keeps counting after a reload and leaves with the turn", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat status line", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "hello");
      await idle(page);
      await say(page, "step");
      const step = page.getByTestId("chat-status-step");
      await expect(step).toHaveText("Run npm test", { timeout: 20_000 });
      await expect(step).toHaveAttribute("title", "Run npm test");
      await expect(page.getByTestId("chat-working")).toHaveCount(1);
      await expect(page.getByTestId("chat-activity")).toHaveCount(0); // one place names the step: the block, not a running group in the feed
      await expect(page.getByTestId("chat-status-time")).toHaveText(/^0:0[1-9]$/, { timeout: 10_000 });
      // O-7 / O-8: sign, step and time are 12 px; the time follows the step; the status row and the block share one left edge
      const px = (id: string) => page.getByTestId(id).evaluate((el) => getComputedStyle(el).fontSize);
      expect(await px("chat-working")).toBe("12px");
      expect(await px("chat-status-step")).toBe("12px");
      expect(await px("chat-status-time")).toBe("12px");
      const stepBox = (await page.getByTestId("chat-status-step").boundingBox())!;
      const timeBox = (await page.getByTestId("chat-status-time").boundingBox())!;
      expect(timeBox.x - (stepBox.x + stepBox.width)).toBeLessThanOrEqual(10); // the line's own gap, not the far edge
      const box = (await page.locator(".chat-box").boundingBox())!;
      const sign = (await page.getByTestId("chat-status-sign").boundingBox())!;
      expect(sign.x - box.x).toBeGreaterThanOrEqual(-1); // inside the conversation's column on a wide pane too,
      expect(sign.x - box.x).toBeLessThanOrEqual(20); // never out at the pane's edge
      await noOverflow(page);
      const lines = await page.getByTestId("chat-working").evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || "20")));
      expect(lines).toBeLessThanOrEqual(2); // one line (padding included)
      const sec = (t: string | null) => { const [m, s] = (t ?? "0:00").split(":").map(Number); return (m ?? 0) * 60 + (s ?? 0); };
      await expect(page.getByTestId("chat-status-time")).toHaveText(/^0:0[3-9]$/, { timeout: 10_000 }); // the turn has run a few seconds
      const before = sec(await page.getByTestId("chat-status-time").textContent());
      await page.reload(); // a reload must not restart the clock
      await expect(page.getByTestId("chat-status-step")).toHaveText("Run npm test", { timeout: 15_000 });
      const after = sec(await page.getByTestId("chat-status-time").textContent());
      expect(before).toBeGreaterThanOrEqual(3);
      expect(after).toBeGreaterThanOrEqual(before); // not lower than before the reload
      expect(after).toBeGreaterThanOrEqual(3); // and clearly not restarted at zero
      await idle(page);
      await expect(page.getByTestId("chat-working")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("a manual /compact says that the conversation is being compacted, also after a reload, and the line goes with it", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat compaction [slow-compact]", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "hello");
      await idle(page);
      await say(page, "/compact");
      await expect(page.getByTestId("chat-status-step")).toHaveText("Compacting the conversation", { timeout: 15_000 });
      await page.reload();
      await expect(page.getByTestId("chat-status-step")).toHaveText("Compacting the conversation", { timeout: 15_000 });
      await expect(page.getByTestId("chat-working")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByTestId("chat-feed-notice").filter({ hasText: "Conversation compacted" })).toBeVisible();
    });
  });

  // @covers FR-01.86
  test("an automatic compaction inside a turn shows the same text and the turn ends normally", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat auto compaction", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "autocompact");
      await expect(page.getByTestId("chat-status-step")).toHaveText("Compacting the conversation", { timeout: 15_000 });
      await idle(page);
      await expect(page.getByTestId("chat-text").filter({ hasText: "Compacted on its own" })).toBeVisible();
      await expect(page.getByTestId("chat-working")).toHaveCount(0);
    });
  });

  // @covers FR-01.86
  test("the message box has no microphone, a 28 px send button (also on touch), and the model menu names family and version", async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat composer", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "hello");
      await idle(page);
      await expect(page.getByTestId("chat-mic")).toHaveCount(0);
      const send = await page.getByTestId("chat-send").boundingBox();
      expect(Math.abs((send?.height ?? 0) - 28)).toBeLessThanOrEqual(1); // painted 28 px on touch too (O-2)
      await page.getByTestId("chat-chip-model").click();
      await expect(page.getByTestId("chat-menu-model")).toBeVisible();
      await expect(page.getByTestId("chat-menu-model-name")).toHaveText(["Default", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "Fable 5.2"]);
      const size = await page.getByTestId("chat-menu-model-item").first().evaluate((el) => getComputedStyle(el).fontSize);
      expect(size).toBe("12px");
      const edges = async (id: string) => { const box = await page.getByTestId(id).boundingBox(); const vw = page.viewportSize()?.width ?? 0; return { left: box?.x ?? -1, right: vw - ((box?.x ?? 0) + (box?.width ?? 0)) }; };
      const model = await edges("chat-menu-model");
      expect(Math.min(model.left, model.right)).toBeGreaterThanOrEqual(8); // never touches a viewport edge
      await page.keyboard.press("Escape");
      await page.getByTestId("chat-chip-mode").click();
      await expect(page.getByTestId("chat-menu-mode")).toBeVisible();
      const mode = await edges("chat-menu-mode");
      expect(Math.min(mode.left, mode.right)).toBeGreaterThanOrEqual(8);
    });
  });

  // @covers FR-01.86
  test("the menu offers the model the CLI listed besides the fixed ones, it can be chosen, and a chat without a model yet names what Default is (O-3, O-6)", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Chat models one", true, async (first) => {
      await open(page, first);
      await say(page, "hello"); // the CLI tells its list
      await expect(page.getByTestId("chat-text").first()).toBeVisible({ timeout: 20_000 }); // the turn has really run before "idle" is read
      await idle(page);
      await expect(page.getByTestId("chat-chip-model")).toBeEnabled({ timeout: 15_000 }); // the turn is over before the menu is used
      await page.getByTestId("chat-chip-model").click();
      await page.getByTestId("chat-menu-model-item").filter({ hasText: "Fable 5.2" }).click();
      await expect(page.getByTestId("chat-chip-model")).toContainText("Fable 5.2", { timeout: 15_000 });
    });
    await withChatTask(request, "Chat models two", true, async (second) => {
      await open(page, second);
      await expect(page.getByTestId("chat-chip-model")).toContainText("Opus 5.5", { timeout: 15_000 }); // no message yet: the name of the default model, not "Default"
      await page.getByTestId("chat-chip-model").click();
      await page.getByTestId("chat-menu-model-item").filter({ hasText: "Fable 5.2" }).click();
      await expect(page.getByTestId("chat-chip-model")).toContainText("Fable 5.2");
    });
  });
});

for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1440, 900]]) {
  test.describe(`chat loading at ${width}`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1440, isMobile: width < 500 });
    // @covers FR-01.86
    test("centres the first turn and places motion inline on the follow-up", async ({page, request}, info) => {
      test.setTimeout(120_000);
      await withChatTask(request, "Synthetic chat loading", true, async taskId => {
        await openTracked(page, `${serverBase()}/tasks/${taskId}`);
        await expect(page.getByTestId("chat-input")).toBeEnabled({timeout:15000});
        await say(page,"step");
        await expect(page.getByTestId("chat-status-step")).toHaveText("Run npm test",{timeout:15000});
        const live = page.getByTestId("chat-live");
        const dots = page.getByTestId("chat-status-sign");
        await expect(live).toHaveAttribute("data-centered");
        const feed = (await page.locator(".chat-feed-wrap").boundingBox())!;
        const signal = (await dots.boundingBox())!;
        expect(Math.abs(signal.x + signal.width/2 - (feed.x + feed.width/2))).toBeLessThan(8);
        const user = (await page.getByTestId("chat-user").last().boundingBox())!;
        const working = (await page.getByTestId("chat-working").boundingBox())!;
        expect(Math.abs(working.y + working.height/2 - (user.y + user.height + feed.y + feed.height)/2)).toBeLessThan(48);
        const opacity = () => dots.locator("span").evaluateAll(nodes => nodes.map(node=>getComputedStyle(node).opacity));
        const a = await opacity();
        await page.waitForTimeout(220);
        expect(await opacity()).not.toEqual(a);
        await page.screenshot({path:info.outputPath("center-first.png")});
        if (width === 390) {
          for (let frame = 0; frame < 8; frame++) {
            await page.getByTestId("chat-working").screenshot({path:info.outputPath(`animation-${frame}.png`)});
            await page.waitForTimeout(120);
          }
        }
        await page.emulateMedia({reducedMotion:"reduce"});
        expect(await dots.locator("span").first().evaluate(node=>getComputedStyle(node).animationName)).toBe("none");
        await page.screenshot({path:info.outputPath("reduced-motion.png")});
        await page.emulateMedia({reducedMotion:"no-preference"});
        await idle(page);
        await expect(dots).toHaveCount(0);
        await say(page,"step");
        await expect(page.getByTestId("chat-status-step")).toHaveText("Run npm test",{timeout:15000});
        await expect(live).not.toHaveAttribute("data-centered");
        expect(await live.evaluate(node=>node.parentElement?.lastElementChild===node)).toBe(true);
        await page.screenshot({path:info.outputPath("inline-followup.png")});
        await idle(page);
        await expect(dots).toHaveCount(0);
      });
    });
  });
}
