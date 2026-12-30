import { expect, test } from '@playwright/test';
import { mockInbox } from '../helpers/inbox-fixture';
import { expectCompactReveal, swipeLeftKeepingOneThird, touchSwipe } from '../helpers/inbox-swipe';

const viewport = { width: 390, height: 844 };

test.describe('Inbox phone swipe actions', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

  test('the swipe cap holds even when larger action labels need more than two thirds', async ({ page }) => {
    const sent = await mockInbox(page);
    await page.goto('/inbox');
    const row = page.getByTestId('inbox-assistant-item-item-1');
    await expect(row).toBeVisible();
    await page.addStyleTag({ content: '.swipe-act { font-size: 24px; }' });
    await swipeLeftKeepingOneThird(page, row, viewport.width * 0.75);
    const strip = row.locator('.swipe-panel--trailing .swipe-acts');
    const { limit, natural } = await strip.evaluate(el => {
      const panel = el as HTMLElement;
      const limit = panel.closest('.swipe-row')!.getBoundingClientRect().width * 2 / 3;
      // The strip mounts during the drag. After checking its capped geometry,
      // measure the same strip and font without the cap, then restore it.
      panel.style.maxWidth = 'none';
      try { return { limit, natural: panel.offsetWidth }; }
      finally { panel.style.removeProperty('max-width'); }
    });
    expect(natural).toBeGreaterThan(limit);
    await page.setViewportSize({ width: 320, height: viewport.height });
    // The row narrows before the cap (a container unit) and the observer catch up:
    // right after the resize, panel and strip can still agree at their old width.
    // Wait for a cap below the earlier one (fully old geometry fits its own cap),
    // for the strip to fit it AND for the panel to follow the strip.
    await expect.poll(() => strip.evaluate((el, earlier) => {
      const panel = el.parentElement!.getBoundingClientRect().width;
      const strip = el.getBoundingClientRect().width;
      const narrowed = el.closest('.swipe-row')!.getBoundingClientRect().width * 2 / 3;
      return narrowed < earlier && strip <= narrowed && Math.abs(panel - strip) < 1;
    }, limit)).toBe(true);
    await expectCompactReveal(row);
    expect(sent).toEqual([]);
  });

  for (const action of ['approve', 'decline', 'discuss'] as const) {
    test(`${action} stays reachable after a phone swipe and never runs on release`, async ({ page }) => {
      const sent = await mockInbox(page);
      await page.goto('/inbox');
      const row = page.getByTestId('inbox-assistant-item-item-1');
      await expect(row).toBeVisible();
      if (action === 'approve') await touchSwipe(page, row, viewport.width * 0.6);
      else await swipeLeftKeepingOneThird(page, row, viewport.width * 0.6);
      const button = row.getByTestId(`inbox-row-item-1-swipe-${action}`);
      await button.tap({ trial: true });
      expect(sent).toEqual([]);
      await expect(page).toHaveURL(url => url.pathname === '/inbox');
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Chromium's raw DevTools drag suppresses the following synthesized tap's
      // click even on static HTML. Separate touch hit testing from click effects.
      await button.click();
      if (action === 'approve') {
        await expect.poll(() => sent.map(url => new URL(url).pathname)).toEqual(['/api/org/items/item-1/approve']);
      } else if (action === 'decline') {
        await expect(page.getByTestId('inbox-row-decline-item-1-decline-reason')).toBeVisible();
        expect(sent).toEqual([]);
      } else {
        await expect(page).toHaveURL(url => url.pathname === '/tasks/task-a');
        expect(sent).toEqual([]);
      }
    });
  }
});
