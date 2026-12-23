/*
 * chat-phone-header-guards.spec.ts - two small geometry guards of FR-01.38 in a real browser on the isolated stack:
 * the knob of a switch sits inside its track, off and on, at a phone width; and the header of a task's page fits at
 * 600 px. A pseudo-element has no bounding box, so the knob's box is worked out from its computed style.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { idle, say, serverBase, setView, withChatTask } from "../helpers/chat-task";

const LONG_TITLE = "A very long task title that has to be cut somewhere because nobody can read all of it at once";

/** The knob's distances from the four outer edges of the track. */
const knob = (sw: Locator) => sw.evaluate((el) => {
  const track = el.getBoundingClientRect();
  const own = getComputedStyle(el);
  const s = getComputedStyle(el, "::before");
  const m = s.transform === "none" ? { e: 0, f: 0 } : new DOMMatrix(s.transform);
  const left = parseFloat(own.borderLeftWidth) + parseFloat(s.left) + m.e;
  const top = parseFloat(own.borderTopWidth) + parseFloat(s.top) + m.f;
  return { left, top, right: track.width - left - parseFloat(s.width), bottom: track.height - top - parseFloat(s.height) };
});

/** Off: inside, mid height, at the left end. On: the mirror place at the right end. The switch is put back afterwards. */
async function expectKnobInPlace(sw: Locator, name: string) {
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await expect(sw).not.toBeChecked();
  const off = await knob(sw);
  await sw.click();
  await expect(sw).toBeChecked({ timeout: 20_000 });
  await expect(sw).toBeEnabled({ timeout: 20_000 });
  const on = await knob(sw);
  await sw.click();
  await expect(sw).not.toBeChecked({ timeout: 20_000 });
  for (const [state, k] of [["off", off], ["on", on]] as const) {
    for (const edge of [k.left, k.top, k.right, k.bottom]) expect(edge, `${name} ${state}: inside the track ${JSON.stringify(k)}`).toBeGreaterThanOrEqual(0);
    expect(Math.abs(k.top - k.bottom), `${name} ${state}: mid height ${JSON.stringify(k)}`).toBeLessThanOrEqual(1);
  }
  expect(off.left, `${name}: off stands at the left end`).toBeLessThan(off.right);
  expect(Math.abs(off.left - on.right), `${name}: off mirrors on`).toBeLessThanOrEqual(1);
}

const headerFits = async (page: Page) => {
  const header = page.getByTestId("task-detail-header");
  await expect(header.getByTestId("task-title-display")).toBeVisible({ timeout: 20_000 });
  await expect(header.getByTestId("task-detail-menu-trigger")).toBeVisible();
  const m = await header.evaluate((el) => ({
    page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    header: [el.scrollWidth, el.clientWidth],
    out: Array.from(el.querySelectorAll("button, a, input, [data-testid='task-title-display']"))
      .map((c) => ({ id: c.getAttribute("data-testid") ?? c.textContent, box: c.getBoundingClientRect() }))
      .filter((c) => c.box.width > 0 && (c.box.left < 0 || c.box.right > document.documentElement.clientWidth))
      .map((c) => c.id),
  }));
  expect(m.page[0], "the page does not scroll sideways").toBeLessThanOrEqual(m.page[1]);
  expect(m.header[0], "the header cuts nothing off").toBeLessThanOrEqual(m.header[1]);
  expect(m.out).toEqual([]);
};

test.describe("phone and header guards", () => {
  // @covers FR-01.38
  test("at a phone width the knob of a switch stays inside it, off and on", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await withChatTask(request, "Switch knob", true, async (taskId) => {
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId("pane-tab-terminal").click();
      await say(page, "hello");
      await idle(page);
      await page.getByTestId("pane-tab-info").click();
      await expectKnobInPlace(page.locator('[data-testid="env-rc-switch"]:visible'), "Remote Control row");
      // Settings shows the chat's Remote Control switch only while tasks are shown as chats.
      await page.goto(`${serverBase()}/settings/terminal`);
      await expectKnobInPlace(page.getByTestId("settings-chat-remote-switch"), "Settings, chat Remote Control");
      await page.goto(`${serverBase()}/settings/standalone-view`);
      await expectKnobInPlace(page.getByTestId("standalone-view-toggle"), "Settings, standalone view");
    });
  });

  // @covers FR-01.38
  test("at 600 px the header of a task fits, with the terminal and with the chat", { tag: ["@FR-01.38"] }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 600, height: 900 });
    await withChatTask(request, LONG_TITLE, true, async (taskId) => {
      // A task that never ran, shown with the terminal: the header carries its widest control, the Launch button.
      await setView(request, "terminal");
      await page.goto(`${serverBase()}/tasks/${taskId}`);
      await expect(page.getByTestId("cta-launch-in-terminal")).toBeVisible({ timeout: 20_000 });
      await headerFits(page);
      await setView(request, "chat");
      await page.reload();
      await expect(page.getByTestId("chat-input")).toBeEnabled({ timeout: 15_000 });
      await headerFits(page);
    });
  });
});
