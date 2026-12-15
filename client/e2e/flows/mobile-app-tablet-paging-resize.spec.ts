import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { TABLET } from '../helpers/motion-measure';

test.describe('portrait tablet paging', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });

  test('keeps the selected column centred as the portrait rail resizes', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'Synthetic tablet paging');
    try {
      await page.goto('/');
      const rail = page.getByTestId('task-board-columns');
      const progress = page.getByTestId('board-column-pages').getByRole('button', { name: 'In progress' });
      await progress.press('Enter');
      const middleOffset = () => rail.evaluate(el => {
        const frame = el.getBoundingClientRect();
        const column = el.querySelector('[data-board-column="in_progress"]')!.getBoundingClientRect();
        return Math.abs(column.left + column.width / 2 - frame.left - frame.width / 2);
      });
      await expect(progress).toHaveAttribute('aria-current', 'true');
      await expect.poll(middleOffset).toBeLessThanOrEqual(2);
      for (const width of [768, TABLET.width]) {
        await page.setViewportSize({ ...TABLET, width });
        await expect(progress).toHaveAttribute('aria-current', 'true');
        await expect.poll(middleOffset).toBeLessThanOrEqual(2);
        if (process.env.TABLET_HEAD_SHOTS) {
          await page.screenshot({ path: `${process.env.TABLET_HEAD_SHOTS}/${width}-board-selected-after-resize.png`, animations: 'disabled' });
        }
      }
    } finally {
      await cleanupBoard(request, board);
    }
  });
});
