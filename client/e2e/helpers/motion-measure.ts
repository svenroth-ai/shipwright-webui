/*
 * Shared measuring for the motion specs (120, 122; FR-01.64): the viewports, the delayed API, the layout-shift counter
 * (with its one narrow title-bar filter), the running-animation list and the screenshots (MOTION_SHOTS).
 */
import type { Page } from "@playwright/test";
import path from "node:path";

export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 820, height: 1180 };
export const TABLET_WIDE = { width: 1180, height: 820 };
export const DESKTOP = { width: 1440, height: 900 };
export const SHOTS = process.env.MOTION_SHOTS;
export const DELAY_MS = 600;

/** Every API read waits, so the loading state is on screen long enough to look at. */
export async function slowApi(page: Page): Promise<void> {
  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "GET") await new Promise((r) => setTimeout(r, DELAY_MS));
    await route.fallback();
  });
}

/**
 * Counts layout shift (CLS) from the first frame on. `headFlap` is for ONE width only, 820px touch (board and, since unit 14 landed, Triage):
 * there the title bar's tool row re-wraps endlessly on its own (head 134 <-> 92px, also on origin/main without any
 * skeleton; tracked in follow-ups.md, "From unit 12"). A shift is left out only when EVERYTHING it moved is on a short
 * whitelist (title bar, nav rail, and the body it pushes down when an entry also names a title-bar node); anything else (banner, row, card, skeleton) counts.
 */
export async function watchShift(page: Page, headFlap = false): Promise<void> {
  await page.addInitScript((flap) => {
    const w = window as unknown as { __cls: number; __shifts: string[] };
    w.__cls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as Array<{ hadRecentInput: boolean; value: number; sources?: Array<{ node?: Element }> }>) {
        if (e.hadRecentInput) continue;
        const moved = (e.sources ?? []).map((s) => s.node as Element | undefined).filter((n): n is Element => !!n); // a pseudo-element has no node
        // Only what the title bar's re-wrap itself moves may be left out; a banner, a row, a card or a skeleton block counts.
        // The head's re-wrap also pushes the body below it (.inbox-body) and the Triage tiles (.triage-tile; seen in one run with the head), but ONLY in an entry that names a head node too:
        // a banner above the body moves the body alone, and that counts.
        const inHead = (n: Element) => !!n.closest?.('.page-head, .sw-rail-item');
        if (flap && moved.some(inHead) && moved.every((n) => inHead(n) || n.matches?.('.inbox-body, .triage-tile'))) continue;
        w.__cls += e.value;
        const what = (e.sources ?? []).map((s) => (s.node ? `${s.node.tagName}.${String((s.node as HTMLElement).className).slice(0, 40)}` : "?"));
        w.__shifts.push(`${e.value.toFixed(3)} ${what.join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  }, headFlap);
}

export const shift = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
export const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts.join("\n"));
/** Running animations; `headFlap` leaves out those in the title bar (the 820px touch re-wrap, see watchShift). */
export const running = (page: Page, headFlap = false) =>
  page.evaluate((flap) =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .filter((a) => !(flap && ((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.closest?.(".page-head")))
      .map((a) => {
        const t = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
        return `${(a as CSSAnimation).animationName ?? a.id} on ${t?.tagName}.${String(t?.className).slice(0, 40)}`;
      }),
  headFlap);

export async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}
