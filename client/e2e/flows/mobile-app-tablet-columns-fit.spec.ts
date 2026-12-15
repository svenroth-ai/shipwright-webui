import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';

for (const hasTouch of [true, false]) {
  test.describe(`${hasTouch ? 'touch' : 'mouse'} side-by-side board`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport: { width: 900, height: 600 }, hasTouch, isMobile: hasTouch, contextOptions: { reducedMotion: 'reduce' } });
    test('keeps the columns within the board at the narrow-band boundary', async ({ page, request }) => {
      const board = await seedBoard(page, request, 'Three columns inside the board');
      try {
        await page.goto('/');
        const sidebar = page.getByTestId('sidebar-inline');
        const expand = sidebar.getByRole('button', { name: 'Expand sidebar' });
        if (await expand.isVisible()) await expand.click();
        await expect(sidebar).toHaveAttribute('data-railed', 'false');
        const rail = page.getByTestId('task-board-columns');
        await expect(rail.locator('[data-board-column]')).toHaveCount(3);
        for (const width of [768, 899, 900, 920, 1180]) {
          await page.setViewportSize({ width, height: 600 });
          await expect(page.getByTestId('board-column-pages')).toHaveCount(0);
          await expect.poll(() => rail.evaluate(el => el.scrollWidth - el.clientWidth), { message: `all three columns fit at ${width}px` }).toBeLessThanOrEqual(1);
          await expect(rail.locator('[data-board-column="done"]')).toBeInViewport({ ratio: 0.98 });
        }
      } finally {
        await cleanupBoard(request, board);
      }
    });
  });
}
