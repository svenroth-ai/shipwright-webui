import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { cleanupTaskCwd, seedTask, type SeededTask } from '../helpers/fixtures';
import { PHONE, TABLET, TABLET_WIDE } from '../helpers/motion-measure';
import { BOTTOM_INSET as bottom, SIDE_INSET as landscapeSide, TOP_INSET as top, clearOfEdges, revealByScrolling } from '../helpers/safe-edge-geometry';

for (const viewport of [PHONE, TABLET, TABLET_WIDE]) {
  test.describe(`touch ${viewport.width}: app-owned edge geometry`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });
    test('first and last Board controls avoid reserved edges while scrolling and after turning', async ({ page, request }) => {
      const board = await seedBoard(page, request, 'Safe area fixture');
      const cdp = await page.context().newCDPSession(page);
      const extra: SeededTask[] = [];
      try {
        for (let i = 0; i < 18; i++) {
          extra.push(await seedTask(request, { projectId: board.project.projectId, title: `Safe area fixture ${i + 1}` }));
        }
        await page.goto('/');
        await expect(page.getByTestId(`task-card-${board.task.taskId}`)).toBeVisible();
        await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
        await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'default');
        for (const size of [viewport, { width: viewport.height, height: viewport.width }]) {
          const side = size.width > size.height ? landscapeSide : 0;
          await page.setViewportSize(size);
          await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: side, right: side } });
          await expect(page.locator('.app-shell')).toHaveCSS('padding-top', `${top}px`);
          const search = page.getByTestId('board-search-input-toggle');
          if (side && size.width >= 768 && size.width < 900) {
            const head = page.getByTestId('task-board-header');
            await expect(head).toHaveAttribute('data-single-row', 'true');
            await expect(head.getByRole('button', { name: 'View and filters' })).toBeInViewport({ ratio: 0.98 });
            const picker = head.getByTestId('project-filter-dropdown');
            await clearOfEdges(picker, size.width, size.height, side);
            await expect.poll(async () => {
              const [project, actions] = await Promise.all([picker.boundingBox(), head.locator('.page-head-end').boundingBox()]);
              return !!project && !!actions && project.x + project.width <= actions.x;
            }).toBe(true);
          }
          try {
            await clearOfEdges(search, size.width, size.height, side);
          } catch (error) {
            const layout = await search.evaluate((button) => {
              const header = button.closest<HTMLElement>('.page-head')!;
              const row = header.querySelector<HTMLElement>('.inner')!;
              const geometry = (el: Element) => ({ ...el.getBoundingClientRect().toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
              return {
                widthClass: document.documentElement.dataset.width,
                fit: header.dataset.fit,
                viewport: [innerWidth, innerHeight],
                button: geometry(button),
                row: { ...geometry(row), gap: getComputedStyle(row).gap, wrap: getComputedStyle(row).flexWrap },
                children: Array.from(row.children).map(geometry),
              };
            });
            await test.info().attach('edge failure geometry', { body: JSON.stringify(layout), contentType: 'application/json' });
            throw error;
          }
          const cardMenus = page.getByTestId(/^task-card-menu-/);
          await expect(cardMenus).toHaveCount(extra.length + 1);
          const tailMenu = cardMenus.last();
          await revealByScrolling(tailMenu);
          await clearOfEdges(search, size.width, size.height, side);
          await clearOfEdges(tailMenu, size.width, size.height, side);
          const pager = page.getByTestId('board-column-pages');
          const last = size.width < 600
            ? page.getByRole('navigation', { name: 'Primary' }).getByRole('link').last()
            : size.width >= 768 && size.width < 900 && size.height >= size.width
              ? pager.getByRole('button', { name: 'Done' })
              : tailMenu;
          await last.scrollIntoViewIfNeeded();
          await clearOfEdges(last, size.width, size.height, side);
          if (side && size.width >= 768 && size.width < 900) {
            const rail = page.getByTestId('task-board-columns');
            const [full, visible] = await rail.evaluate((el) => [el.scrollWidth, el.clientWidth]);
            expect(full, 'three side-by-side columns fit inside the safe area').toBeLessThanOrEqual(visible + 1);
          }
          const scroller = page.getByTestId('main-scroll-container');
          if (size.width >= 600) await expect(scroller).toHaveCSS('padding-bottom', `${bottom}px`);
          expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
        }
      } finally {
        await cdp.detach();
        for (const task of extra) await cleanupTaskCwd(request, task);
        await cleanupBoard(request, board);
      }
    });
  });
}
