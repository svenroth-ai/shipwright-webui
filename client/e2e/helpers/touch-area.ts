/*
 * What a finger meets (FR-01.38): the drawn box of a control united with its transparent `::before` /
 * `::after` area, and a hit test that proves no neighbour takes a tap inside it.
 */
import { expect, type Locator } from "@playwright/test";

export interface Touch {
  /** the drawn box */
  w: number;
  h: number;
  font: string;
  /** Extents of the box united with its absolutely positioned pseudo areas: sizes only, no position. An area
   *  need not be centred on its control (the chat composer's round controls lean to one side). */
  areaW: number;
  areaH: number;
}

export function touchOf(locator: Locator): Promise<Touch> {
  return locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    let areaW = box.width;
    let areaH = box.height;
    for (const pseudo of ["::before", "::after"]) {
      const s = getComputedStyle(el, pseudo);
      // a switch draws its knob with ::before: a knob is smaller than the box and changes nothing
      if (s.content === "none" || s.position !== "absolute") continue;
      areaW = Math.max(areaW, parseFloat(s.width) || 0);
      areaH = Math.max(areaH, parseFloat(s.height) || 0);
    }
    const round = (n: number) => Math.round(n * 10) / 10;
    return { w: round(box.width), h: round(box.height), font: getComputedStyle(el).fontSize, areaW: round(areaW), areaH: round(areaH) };
  });
}

/** A tap 21px above, at and below the centre of the control reaches that control and no neighbour. */
export async function expectReach(locator: Locator, where: string): Promise<void> {
  const taken = await locator.evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    return [-21, 0, 21].flatMap((dy) => {
      const hit = document.elementFromPoint(x, r.top + r.height / 2 + dy);
      const mine = !!hit && (el === hit || el.contains(hit) || (hit.closest("label") as HTMLLabelElement | null)?.control === el);
      const name = hit?.closest("[data-testid]")?.getAttribute("data-testid") ?? hit?.tagName ?? "nothing";
      return mine ? [] : [`${dy}px: ${name}`];
    });
  });
  expect(taken, `${where}: tap goes elsewhere`).toEqual([]);
}
