/* Swiping an Inbox row by finger, and what the revealed buttons must look like. */
import { expect, type Locator, type Page } from "@playwright/test";

export async function touchSwipe(
  page: Page, target: Locator, dx: number, duringDrag?: () => Promise<void>, beforeMove?: () => Promise<void>,
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width / 2 - dx / 2;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
    try {
      await beforeMove?.();
      for (let i = 1; i <= 8; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + (dx * i) / 8, y }] });
        await duringDrag?.();
      }
    } finally {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
  } finally {
    await cdp.detach();
  }
}

export async function swipeLeftKeepingOneThird(page: Page, row: Locator, dx: number) {
  let minimumVisible = 1;
  await touchSwipe(page, row, -dx, async () => {
    const { visible, width } = await inboxRevealGeometry(row);
    minimumVisible = Math.min(minimumVisible, visible / width);
  });
  expect(minimumVisible, "at least one third stays visible while dragging").toBeGreaterThanOrEqual(1 / 3);
  expect(minimumVisible, "the gesture actually moves the row").toBeLessThan(1);
  await expectCompactReveal(row);
}

async function inboxRevealGeometry(row: Locator) {
  return row.evaluate(el => {
    const frame = el.querySelector('.swipe-row')!.getBoundingClientRect();
    const slide = el.querySelector('.swipe-slide')!.getBoundingClientRect();
    return { width: frame.width, visible: Math.min(frame.right, slide.right) - Math.max(frame.left, slide.left) };
  });
}

/** A compact Inbox reveal leaves one third visible and every action tappable. */
export async function expectCompactReveal(row: Locator): Promise<void> {
  const geometry = await inboxRevealGeometry(row);
  expect(geometry.visible).toBeGreaterThanOrEqual(geometry.width / 3);
  const actions = await row.locator('.swipe-act').all();
  expect(actions.length).toBeGreaterThan(0);
  for (const action of actions) {
    const rect = (await action.boundingBox())!;
    expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
    await action.tap({ trial: true });
  }
}

/** One line per button, icon beside the label, 16px, and every button fully in the row. */
export async function expectWideActions(row: Locator): Promise<void> {
  await expect
    .poll(() =>
      row.evaluate((el) => {
        const panel = el.querySelector(".swipe-panel")!.getBoundingClientRect();
        return [...el.querySelectorAll<HTMLElement>(".swipe-act")].flatMap((b) => {
          const r = b.getBoundingClientRect();
          const icon = b.querySelector("svg")!.getBoundingClientRect();
          const label = b.lastElementChild!.getBoundingClientRect();
          const bad: string[] = [];
          if (r.left < panel.left - 1 || r.right > panel.right + 1) bad.push("clipped");
          if (label.height > 23) bad.push("label wraps");
          if (icon.right > label.left) bad.push("icon not beside the label");
          if (getComputedStyle(b).fontSize !== "16px") bad.push("font size");
          return bad.map((what) => `${b.textContent}: ${what}`);
        });
      }),
    )
    .toEqual([]);
}
