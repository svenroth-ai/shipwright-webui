/*
 * Campaigns and pipelines are one-line strips on the board; their full card is
 * mounted only while the strip is open (FR-01.38).
 */
import { expect, type Page } from "@playwright/test";

async function openStrip(page: Page, testId: string): Promise<void> {
  const toggle = page.getByTestId(`${testId}-toggle`);
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

export const openCampaign = (page: Page, slug: string) => openStrip(page, `campaign-strip-${slug}`);
export const openPipeline = (page: Page, runId: string) => openStrip(page, `pipeline-strip-${runId}`);
