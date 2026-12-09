/* Page helpers of the Triage device specs (119, 119c). */
import { expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";

import { CRIT } from "./triage-devices-fixture";

export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 820, height: 1180 };
export const TABLET_WIDE = { width: 1180, height: 820 };
export const DESKTOP = { width: 1440, height: 900 };
const SHOTS = process.env.TRIAGE_SHOTS;

/** Every request that would change a triage item. */
export function writes(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && /triage/.test(r.url())) sent.push(`${r.method()} ${r.url()}`);
  });
  return sent;
}

export async function open(page: Page): Promise<void> {
  await page.goto("/triage");
  await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible({ timeout: 35_000 });
  await expect(page.getByTestId("triage-item-trg-1190b001")).toBeVisible({ timeout: 35_000 });
}

export async function settled(locator: Locator): Promise<void> {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

export async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.evaluate(() => {
    document.querySelector(".triage-pills")?.scrollTo(0, 0);
    if (!document.querySelector('[role="dialog"]')) document.querySelector(".inbox-scroll")?.scrollTo(0, 0);
  });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

export async function openDetails(page: Page, id: string): Promise<Locator> {
  await page.getByTestId(`triage-item-${id}-title`).click();
  const details = page.getByTestId("triage-detail-modal");
  await expect(details).toBeVisible();
  return details;
}
