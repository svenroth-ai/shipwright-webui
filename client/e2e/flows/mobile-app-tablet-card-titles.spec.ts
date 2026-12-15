import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { apiUrl } from '../helpers/env';

for (const height of [600, 1180]) {
  test.describe(`820×${height} touch card titles`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport: { width: 820, height }, hasTouch: true, isMobile: true });

    test('a wide title ends in an ellipsis and remains available in full', async ({ page, request }) => {
      const board = await seedBoard(page, request, 'Wide tablet title fixture');
      const { taskId } = board.task;
      const title = 'W'.repeat(60);
      try {
        expect((await request.patch(apiUrl(`/api/external/tasks/${taskId}`), { data: { title } })).ok()).toBe(true);
        await page.goto('/');
        const card = page.getByTestId(`task-card-${taskId}`);
        const label = card.locator('.task-card-title');
        await expect(label).toHaveText(title);
        const geometry = await label.evaluate(el => {
          const style = getComputedStyle(el);
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.getBoundingClientRect();
          const visible = [...range.getClientRects()].filter(rect => rect.bottom <= box.bottom + 1);
          return { lines: new Set(visible.map(rect => rect.top)).size, hidesOverflow: style.overflow === 'hidden',
            clamp: style.webkitLineClamp, moreText: el.scrollHeight > el.clientHeight };
        });
        expect.soft(geometry).toEqual({ lines: 3, hidesOverflow: true, clamp: '3', moreText: true });
        await expect.soft(label).toHaveAttribute('title', title);
        await label.tap();
        await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}$`));
        const detailTitle = page.getByTestId('task-title-display');
        await expect(detailTitle).toHaveAccessibleName(`${title} (show full title)`);
        await detailTitle.tap();
        await expect(page.getByTestId('task-title-popover').getByText(title, { exact: true })).toBeVisible();
      } finally {
        await cleanupBoard(request, board);
      }
    });
  });
}
