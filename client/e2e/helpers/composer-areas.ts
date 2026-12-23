/*
 * The touch areas of the message box's bottom row (FR-01.86): where each control's `::after` really lies,
 * which control a finger meets all over it, and that no two areas share a point.
 */
import { expect, type Page } from "@playwright/test";

/** Narrows both pills to one character: shorter than any label the app can show. */
export async function shortLabels(page: Page): Promise<void> {
  await page.locator(".chat-chip > span").evaluateAll((spans) => spans.forEach((span) => { span.textContent = "X"; }));
}

export async function expectAreasApart(page: Page, ids: string[], state: string): Promise<void> {
  const areas = await page.evaluate((wanted) => wanted.map((id) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const r = el.getBoundingClientRect();
    const box = getComputedStyle(el);
    const a = getComputedStyle(el, "::after");
    const move = new DOMMatrixReadOnly(a.transform === "none" ? undefined : a.transform);
    const x = r.left + parseFloat(box.borderLeftWidth) + parseFloat(a.left) + move.m41;
    const y = r.top + parseFloat(box.borderTopWidth) + parseFloat(a.top) + move.m42;
    const w = parseFloat(a.width);
    const h = parseFloat(a.height);
    // a grid over the whole area, one pixel inside its edges: every point must be this control's
    const along = (from: number, size: number) => [from + 1, from + size / 4, from + size / 2, from + (size * 3) / 4, from + size - 1];
    const taken = along(x, w).flatMap((px) => along(y, h).flatMap((py) => {
      const hit = document.elementFromPoint(px, py)?.closest("[data-testid]")?.getAttribute("data-testid") ?? "nothing";
      return hit === id ? [] : [`${Math.round(px - x)},${Math.round(py - y)}: ${hit}`];
    }));
    const cut = [...el.querySelectorAll("span")].some((span) => span.clientWidth > 0 && span.scrollWidth > span.clientWidth);
    return { id, x, y, w, h, taken, cut };
  }), ids);
  for (const [i, a] of areas.entries()) {
    expect(Math.min(a.w, a.h), `${state}, ${a.id}: area`).toBeGreaterThanOrEqual(43.9);
    expect(a.taken, `${state}, ${a.id}: a tap inside its area goes elsewhere`).toEqual([]);
    expect(a.cut, `${state}, ${a.id}: label is cut`).toBe(false);
    for (const b of areas.slice(i + 1)) {
      const over = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      expect(over, `${state}, ${a.id} and ${b.id} overlap`).toBeLessThanOrEqual(0.5);
    }
  }
}
