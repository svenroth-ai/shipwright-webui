/*
 * The Environment card's switch row (FR-01.86): how far the switch's centre line is from its label's, read in
 * one step so that content loading above the card cannot move the row between two reads.
 */
import type { Page } from "@playwright/test";

export function rowCentreOffset(page: Page): Promise<number> {
  return page.locator("[data-testid=env-remote-control]:visible").first().evaluate((row) => {
    const centre = (el: Element) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
    const sw = row.querySelector('[data-testid="env-rc-switch"]');
    const label = row.querySelector("label");
    return sw && label ? Math.abs(centre(sw) - centre(label)) : Number.MAX_SAFE_INTEGER; // not drawn yet: poll again
  });
}
