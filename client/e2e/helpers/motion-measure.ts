/*
 * Shared measuring for the motion specs (120, 122; FR-01.64): the viewports, the delayed API, the layout-shift counter
 * the running-animation list and the screenshots (MOTION_SHOTS).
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

/** Count all layout shifts not attributed to recent user input. */
export async function watchShift(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number; __headerCls: number; __shifts: string[] };
    w.__cls = 0;
    w.__headerCls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as Array<{ hadRecentInput: boolean; value: number; sources?: Array<{ node?: Element }> }>) {
        if (e.hadRecentInput) continue;
        w.__cls += e.value;
        const sources = e.sources ?? [];
        if (sources.length && sources.every(({ node }) => node instanceof Element && node.closest('.page-head-tools, .page-head-end'))) {
          w.__headerCls += e.value;
        }
        const what = sources.map((s) => (s.node ? `${s.node.tagName}.${String((s.node as HTMLElement).className).slice(0, 40)}` : "?"));
        w.__shifts.push(`${e.value.toFixed(3)} ${what.join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

export const shift = (page: Page) => page.evaluate(() => (window as unknown as { __cls: number }).__cls);
export const headerShift = (page: Page) => page.evaluate(() => (window as unknown as { __headerCls: number }).__headerCls);
export const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts.join("\n"));
/** Running animations, including the title bar. */
export const running = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => {
        const t = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
        return `${(a as CSSAnimation).animationName ?? a.id} on ${t?.tagName}.${String(t?.className).slice(0, 40)}`;
      }),
  );

export async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}
