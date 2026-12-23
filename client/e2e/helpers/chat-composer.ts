/*
 * Where Send and Stop stand (FR-01.86): at the end of the box's bottom row, on the line of the plus button and
 * the two pills, under a field that uses the box's whole width.
 */
import { expect, type Page } from "@playwright/test";

export async function expectActionsInBar(page: Page, id: "chat-send" | "chat-stop"): Promise<void> {
  await expect(page.getByTestId(id)).toBeVisible();
  const m = await page.evaluate((target) => {
    const rect = (s: string) => document.querySelector(`[data-testid="${s}"]`)!.getBoundingClientRect();
    const box = document.querySelector<HTMLElement>(".chat-box")!;
    const b = box.getBoundingClientRect();
    const css = getComputedStyle(box);
    const left = b.left + parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft);
    const right = b.right - parseFloat(css.borderRightWidth) - parseFloat(css.paddingRight);
    const [action, send, plus, field] = [rect(target), rect("chat-send"), rect("chat-attach"), rect("chat-input")];
    const row = ["chat-attach", "chat-chip-model", "chat-chip-mode", "chat-stop", "chat-send"]
      .filter((s) => document.querySelector(`[data-testid="${s}"]`)).map(rect);
    return {
      offLine: Math.abs(action.top + action.height / 2 - (plus.top + plus.height / 2)),
      offEnd: Math.abs(send.right - right),
      offWidth: Math.abs(field.width - (right - left)),
      under: action.top - field.bottom,
      overlaps: row.slice(1).filter((r, i) => r.left < row[i].right - 0.5).length,
    };
  }, id);
  expect(m.offLine, `${id} on the plus button's line`).toBeLessThanOrEqual(1);
  expect(m.offEnd, "send ends the row").toBeLessThanOrEqual(2);
  expect(m.offWidth, "the field uses the box's width").toBeLessThanOrEqual(2);
  expect(m.under, `${id} under the field`).toBeGreaterThanOrEqual(0);
  expect(m.overlaps, "nothing in the row overlaps").toBe(0);
}
