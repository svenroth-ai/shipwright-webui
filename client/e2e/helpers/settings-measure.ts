/** Measurements shared by the Settings, Diagnostics and More specs (spec 117). */
import { expect, type Page } from "@playwright/test";
import { measure } from "./touch-measure";

export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Names every help text whose control does not start below it, and how many pairs were seen. */
export function helpAboveControl(page: Page): Promise<{ pairs: number; offenders: string[] }> {
  return page.evaluate(() => {
    const offenders: string[] = [];
    let pairs = 0;
    for (const help of document.querySelectorAll<HTMLElement>("[data-settings-help]")) {
      const key = help.dataset.settingsHelp!;
      const control = document.getElementById(key) ?? document.querySelector(`[data-testid="${key}"]`);
      if (!control) {
        offenders.push(`${key}: no control with this id or test id`);
        continue;
      }
      pairs++;
      const gap = control.getBoundingClientRect().top - help.getBoundingClientRect().bottom;
      if (gap < -0.5) offenders.push(`${key}: starts ${Math.round(-gap)}px above the end of its help`);
    }
    return { pairs, offenders };
  });
}

export function overflow(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push("page scrolls sideways");
    const root = document.querySelector('[data-testid="main-scroll-container"]')!;
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollWidth > el.clientWidth + 1) {
        out.push(`${el.dataset.testid ?? el.className} scrolls sideways`);
      }
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.right > innerWidth + 0.5) out.push(`${el.dataset.testid ?? el.tagName} ends at ${r.right}`);
    }
    return out;
  });
}

export async function touchRules(page: Page): Promise<void> {
  expect(await measure(page, "smallText(12)")).toEqual([]);
  expect(await measure(page, "smallFields(16)")).toEqual([]);
  expect(await measure(page, "smallTargets(44)")).toEqual([]);
}

/** The end of the page's scroller can be brought above the tab bar. */
export async function endsAboveTabBar(page: Page): Promise<void> {
  const bottoms = await page.evaluate(() => {
    const barTop = document.querySelector('[data-testid="tab-bar"]')!.getBoundingClientRect().top;
    const shell = document.querySelector('[data-testid="main-scroll-container"]')!;
    return [...shell.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.tagName !== "TEXTAREA")
      .map((s) => {
        s.scrollTop = s.scrollHeight;
        const last = [...s.children].filter((c) => c.getBoundingClientRect().height > 0).pop();
        return (last?.getBoundingClientRect().bottom ?? 0) - barTop;
      });
  });
  expect(bottoms.length).toBeGreaterThan(0);
  for (const past of bottoms) expect(past).toBeLessThanOrEqual(0.5);
}
