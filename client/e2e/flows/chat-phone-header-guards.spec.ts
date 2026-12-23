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

/**
 * On a touch device the finger gets 44 x 44 px: from the switch's own ::after (a row of the info panel) or from the
 * label row that toggles it (Settings). Measured on the carrier, then probed 21 px from the switch's centre.
 */
async function expectTouchTarget(sw: Locator, name: string) {
  if (!(await sw.evaluate(() => matchMedia("(pointer: coarse)").matches))) return;
  await sw.scrollIntoViewIfNeeded();
  const t = await sw.evaluate((el: HTMLInputElement) => {
    const after = getComputedStyle(el, "::after");
    const label = el.closest("label") ?? el.labels?.[0] ?? null;
    const own = after.content !== "none" && after.position === "absolute";
    const box = label?.getBoundingClientRect();
    const size = own ? [parseFloat(after.width), parseFloat(after.height)] : [box?.width ?? 0, box?.height ?? 0];
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    const missed = ([[-21, 0], [21, 0], [0, -21], [0, 21]] as const).filter(([dx, dy]) => {
      const hit = document.elementFromPoint(x + dx, y + dy);
      return !(hit === el || (hit !== null && label?.contains(hit) === true));
    });
    return { carrier: own ? "::after" : "label", size, missed };
  });
  console.log(`touch target ${name}: ${t.carrier} ${t.size.join(" x ")}`);
  for (const side of t.size) expect(side, `${name}: 44 px on the ${t.carrier}`).toBeGreaterThanOrEqual(44);
  expect(t.missed, `${name}: probes 21 px from the centre`).toEqual([]);
}

/** Off: inside, mid height, at the left end. On: the mirror place at the right end. The switch is put back afterwards. */
async function expectKnobInPlace(sw: Locator, name: string) {
  await expect(sw).toBeVisible({ timeout: 20_000 });
  await expect(sw).not.toBeChecked();
  await expectTouchTarget(sw, name);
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
