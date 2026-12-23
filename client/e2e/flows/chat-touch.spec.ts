/*
 * chat-touch.spec.ts - the chat on touch devices (FR-01.86 unit 3a: O-2 control sizes, O-4 Enter) in a real browser on the isolated
 * stack. Runs on the tablet-touch project (820 px, coarse pointer; the spec also drives 1180 px landscape) and on the phone project.
 * The CLI is the stand-in fake-claude.mjs.
 */
import { test, expect, type Page } from "@playwright/test";

import { idle, say, serverBase, withChatTask } from "../helpers/chat-task";
import { expectActionsInBar } from "../helpers/chat-composer";
import { expectAreasApart, shortLabels } from "../helpers/composer-areas";
import { rowCentreOffset } from "../helpers/switch-row";

const ROW = ["chat-attach", "chat-chip-model", "chat-chip-mode", "chat-stop", "chat-send"];
const phone = () => test.info().project.name === "mobile-chromium";
const open = async (page: Page, taskId: string) => {
  await page.goto(`${serverBase()}/tasks/${taskId}`);
  await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
  if (phone()) await page.getByTestId("pane-tab-terminal").click().catch(() => undefined);
};
/** The testid of the element a touch at (x, y) would hit. */
const hit = (page: Page, x: number, y: number) =>
  page.evaluate(([px, py]) => (document.elementFromPoint(px as number, py as number)?.closest("[data-testid]") as HTMLElement | null)?.dataset.testid ?? null, [x, y]);

test.describe("chat controls on touch", () => {
  // @covers FR-01.86
  test("send, plus and the two pills paint at the mouse size and keep a 44 px hit area that does not catch the field", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Touch sizes", true, async (taskId) => {
      for (const size of phone() ? [{ width: 390, height: 844 }] : [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
        await page.setViewportSize(size);
        await open(page, taskId);
        await page.getByTestId("chat-input").fill("x");
        const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
        const send = await box("chat-send");
        const plus = await box("chat-attach");
        const model = await box("chat-chip-model");
        const mode = await box("chat-chip-mode");
        expect(Math.abs(send.height - 28)).toBeLessThanOrEqual(1);
        expect(Math.abs(plus.width - 28) + Math.abs(plus.height - 28)).toBeLessThanOrEqual(2);
        expect(Math.abs(model.height - 26)).toBeLessThanOrEqual(1);
        expect(Math.abs(mode.height - 26)).toBeLessThanOrEqual(1);
        // a touch 5 px beyond the painted box still reaches the control (vertical for all, horizontal for the round ones)
        const cx = (b: { x: number; width: number }) => b.x + b.width / 2;
        const cy = (b: { y: number; height: number }) => b.y + b.height / 2;
        expect(await hit(page, cx(send), send.y + send.height + 5)).toBe("chat-send");
        expect(await hit(page, cx(plus), plus.y + plus.height + 5)).toBe("chat-attach");
        expect(await hit(page, cx(model), model.y + model.height + 5)).toBe("chat-chip-model");
        expect(await hit(page, cx(mode), mode.y - 5)).toBe("chat-chip-mode");
        expect(await hit(page, cx(plus), cy(plus))).toBe("chat-attach");
        // the invisible area never takes a touch meant for the field
        const field = await box("chat-input");
        expect(await hit(page, field.x + 20, field.y + field.height / 2)).toBe("chat-input");
        expect(await hit(page, field.x + field.width / 2, field.y + 6)).toBe("chat-input");
      }
    });
  });
});

test.describe("hit areas of the composer row (fix round 2)", () => {
  // @covers FR-01.86
  test("20 px above and below the centre of send, stop, plus and each pill reaches that control, and Stop's right edge is Stop, not Send", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Touch hit areas", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "long"); // a turn that runs until it is stopped: Stop stays shown
      await expect(page.getByTestId("chat-stop")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-input").fill("next");
      const ids = ["chat-send", "chat-stop", "chat-attach", "chat-chip-model", "chat-chip-mode"];
      for (const id of ids) {
        const b = (await page.getByTestId(id).boundingBox())!;
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        expect(await hit(page, cx, cy - 20), id + " above").toBe(id);
        expect(await hit(page, cx, cy + 20), id + " below").toBe(id);
      }
      const stop = (await page.getByTestId("chat-stop").boundingBox())!;
      expect(await hit(page, stop.x + stop.width - 1, stop.y + stop.height / 2)).toBe("chat-stop");
      expect(await hit(page, stop.x + stop.width - 1, stop.y - 4)).toBe("chat-stop");
    });
  });
});

test.describe("touch areas of the composer row", () => {
  // @covers FR-01.86
  test("every control of the bottom row has a 44 by 44 px area of its own that overlaps no neighbour, and no label is cut", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Touch areas", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "long"); // a turn that runs until it is stopped: the row is at its fullest
      await expect(page.getByTestId("chat-stop")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-input").fill("next");
      await expectActionsInBar(page, "chat-stop");
      await expectAreasApart(page, ROW, "running");
      await page.getByTestId("chat-stop").click();
      await idle(page);
    });
  });
});

test.describe("touch areas with short labels and a narrow row", () => {
  // @covers FR-01.86
  test("no two areas overlap with the shortest pill labels, idle, running, narrow, and beside Cancel start", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await withChatTask(request, "Touch short labels", true, async (taskId) => {
      await open(page, taskId);
      await page.getByTestId("chat-input").fill("x");
      await shortLabels(page);
      await expectAreasApart(page, ROW.filter((id) => id !== "chat-stop"), "idle");
      await say(page, "long");
      await expect(page.getByTestId("chat-stop")).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("chat-input").fill("next");
      await shortLabels(page);
      await expectAreasApart(page, ROW, "running");
      await page.locator(".chat-composer").evaluate((el) => { (el as HTMLElement).style.width = "230px"; });
      await expectAreasApart(page, ROW, "narrow row");
      await page.locator(".chat-composer").evaluate((el) => { (el as HTMLElement).style.width = ""; });
      await page.getByTestId("chat-stop").click();
      await idle(page);
    });
    await withChatTask(request, "Touch cancel start [hang-start]", true, async (taskId) => {
      await open(page, taskId);
      await say(page, "hello");
      await expect(page.getByTestId("chat-stop")).toHaveText("Cancel start", { timeout: 20_000 });
      await page.getByTestId("chat-input").fill("next");
      await shortLabels(page);
      await expectAreasApart(page, ROW, "cancel start");
      await page.getByTestId("chat-stop").click();
    });
  });
});

test.describe("Enter on touch (O-4)", () => {
  // @covers FR-01.86
  test("Enter sends on a tablet and breaks the line on a phone; Shift+Enter breaks the line everywhere", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Touch enter", true, async (taskId) => {
      await open(page, taskId);
      const field = page.getByTestId("chat-input");
      await expect(field).toHaveAttribute("enterkeyhint", phone() ? "enter" : "send");
      await field.fill("line one");
      await field.press("Shift+Enter");
      await field.pressSequentially("line two");
      await expect(field).toHaveValue("line one\nline two");
      await field.press("Enter");
      if (phone()) {
        await expect(field).toHaveValue("line one\nline two\n");
        await expect(page.getByTestId("chat-user")).toHaveCount(0);
        await page.getByTestId("chat-send").click();
      }
      await expect(page.getByTestId("chat-user").first()).toContainText("line one", { timeout: 20_000 });
      await expect(field).toHaveValue("");
      await idle(page);
    });
  });
});

test.describe("Environment card on touch (O-5)", () => {
  // @covers FR-01.86
  test("switch and pills paint compact, share the label's centre line and keep a touch target", { tag: ["@FR-01.86"] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await withChatTask(request, "Touch environment", true, async (taskId) => {
      for (const size of phone() ? [{ width: 390, height: 844 }] : [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
        await page.setViewportSize(size);
        await open(page, taskId);
        await page.getByTestId("chat-input").fill("hi");
        await page.getByTestId("chat-send").click();
        await idle(page);
        const infoTab = page.getByTestId("pane-tab-info");
        if (await infoTab.isVisible()) await infoTab.click();
        const sw = page.locator("[data-testid=env-rc-switch]:visible").first();
        // both boxes are read in one step: cards above may still be loading and move the row between two reads
        await expect.poll(() => rowCentreOffset(page), { message: "switch and label share one centre line" }).toBeLessThanOrEqual(2);
        const s = (await sw.boundingBox())!;
        expect(Math.abs(s.width - 36)).toBeLessThanOrEqual(1);
        expect(Math.abs(s.height - 22)).toBeLessThanOrEqual(1);
        // a touch 8 px above or below the painted switch still reaches it
        expect(await hit(page, s.x + s.width / 2, s.y + s.height + 8)).toBe("env-rc-switch");
        expect(await hit(page, s.x + s.width / 2, s.y - 8)).toBe("env-rc-switch");
      }
    });
  });
});
