import path from 'node:path';
import type { Page } from '@playwright/test';

export async function captureUnit3(page: Page, state: string) {
  const directory = process.env.UNIT3_SHOTS;
  if (!directory) return;
  const input = await page.evaluate(() => document.documentElement.dataset.input);
  const viewport = page.viewportSize();
  if (!viewport || !input) throw new Error('The review viewport and input mode must be known before capture');
  await page.screenshot({
    path: path.join(directory, `${viewport.width}x${viewport.height}-${input}-${state}.png`),
    animations: 'disabled',
  });
}
