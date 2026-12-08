/* Swiping an Inbox row by finger, and what the revealed buttons must look like. */
import { expect, type Locator, type Page } from "@playwright/test";

export async function touchSwipe(page: Page, target: Locator, dx: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width / 2 - dx / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + (dx * i) / 8, y }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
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
