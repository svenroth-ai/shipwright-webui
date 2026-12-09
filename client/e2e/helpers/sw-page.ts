import { expect, type Page } from "@playwright/test";

// Page helpers of the service worker specs (120-pwa, 121-pwa-updates).
/** Opens a page and waits until the worker has installed and controls it. */
export async function controlled(page: Page, url = "/"): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("main-scroll-container")).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 60_000 });
}

export const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const cacheKeys = (page: Page) => page.evaluate(() => caches.keys());
export const cachedUrls = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const r of await (await caches.open(name)).keys()) out.push(new URL(r.url).pathname);
    }
    return out.sort();
  });
