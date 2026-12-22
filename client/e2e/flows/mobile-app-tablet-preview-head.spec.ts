import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { clearOfEdges, SIDE_INSET, TOP_INSET, BOTTOM_INSET } from '../helpers/safe-edge-geometry';
import { sampleTabletHeader } from '../helpers/tablet-header-geometry';
import { touchOf } from "../helpers/touch-area";

for (const width of [768, 820, 888, 892]) test.describe(`Board search at ${width} touch with expanded navigation`, { tag: ['@FR-01.38'] }, () => {
  const viewport = { width, height: 1024 };
  test.use({ viewport, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });

  test('Preview and all other actions stay reachable inside the side insets', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'Synthetic tablet preview');
    const cdp = await page.context().newCDPSession(page);
    const capture = async (name: string) => {
      if (process.env.TABLET_PREVIEW_EVIDENCE === '1') {
        await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' });
      }
    };
    try {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {
        insets: { top: TOP_INSET, bottom: BOTTOM_INSET, left: SIDE_INSET, right: SIDE_INSET },
      });
      // Enable the capability without spawning any preview server.
      await page.route(`**/api/external/projects/${board.project.projectId}/actions`, async route => {
        const response = await route.fetch();
        const result = await response.json();
        await route.fulfill({ response, json: { ...result, preview: { ...result.preview, enabled: true } } });
      });
      if (width === 768) {
        await page.route(`**/api/external/projects/${board.project.projectId}/compliance`, route => route.fulfill({ json: {
          status: 'ok', grade: 'A', score: 99, verdict: 'Synthetic grade', generatedAt: '2026-12-13T00:00:00Z',
          controlVerdictMarkdown: 'Synthetic grade details', ciSecurityMarkdown: '', dimensions: [],
        } }));
      }
      await page.goto('/');
      const sidebar = page.getByTestId('sidebar-inline');
      const expand = sidebar.getByRole('button', { name: 'Expand sidebar' });
      if (await expand.isVisible()) await expand.tap();
      await expect(sidebar).toHaveAttribute('data-railed', 'false');
      const head = page.getByTestId('task-board-header');
      await expect(head.getByTestId('preview-button')).toBeVisible();
      const input = head.getByTestId('board-search-input');
      const toggle = head.getByTestId('board-search-input-toggle');
      const open = await sampleTabletHeader(head, async () => {
        await toggle.tap();
        await expect(input).toBeFocused();
        await capture('preview search open');
      });
      await test.info().attach('first open through five seconds', { body: JSON.stringify(open), contentType: 'application/json' });
      expect(open.heights).toEqual([92]);
      expect(open.issues).toEqual([]);
      await expect(toggle).toBeHidden();
      expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(96);

      for (const control of [head.getByTestId('project-filter-dropdown'),
        head.getByRole('button', { name: 'View and filters' }),
        head.getByRole('button', { name: 'Preview', exact: true }),
        ...(width === 768 ? [] : [head.getByTestId('plain-claude-button')]),
        head.getByTestId('create-menu-primary'), head.getByTestId('create-menu-caret'),
        head.getByRole('button', { name: 'Close search' })]) {
        await clearOfEdges(control, viewport.width, viewport.height, SIDE_INSET);
        // drawn at the mouse size; in the narrow Preview header (4px gaps) the areas split at the midpoint, 40px wide
        const touch = await touchOf(control);
        expect(touch.areaW).toBeGreaterThanOrEqual(40);
        expect(touch.areaH).toBeGreaterThanOrEqual(44);
        await control.tap({ trial: true });
      }
      // a finger between two neighbours reaches one of them only: no touch area runs into the next
      const overlaps = await head.locator('button:visible, a[href]:visible').evaluateAll((els) => {
        const areas = els.map((el) => {
          const r = el.getBoundingClientRect();
          const before = getComputedStyle(el, '::before');
          const w = before.content === 'none' ? r.width : Math.max(r.width, parseFloat(before.width) || 0);
          return { id: el.getAttribute('data-testid') ?? '?', y: r.y + r.height / 2, left: r.x + r.width / 2 - w / 2, right: r.x + r.width / 2 + w / 2 };
        }).sort((p, q) => p.left - q.left);
        return areas.slice(1).flatMap((next, i) => (Math.abs(next.y - areas[i].y) < 20 && areas[i].right - next.left > 0.5 ? [`${areas[i].id} into ${next.id}: ${areas[i].right - next.left}`] : []));
      });
      expect(overlaps).toEqual([]);
      const picker = head.getByTestId('project-filter-dropdown');
      expect((await picker.locator('.truncate').boundingBox())!.width).toBeGreaterThanOrEqual(64);
      expect(await picker.evaluate(el => {
        const control = el.getBoundingClientRect();
        const caret = el.querySelector('svg')!.getBoundingClientRect();
        return caret.width > 0 && caret.right <= control.right - 1;
      })).toBe(true);
      await picker.tap();
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      if (width === 768) {
        await expect(head.getByTestId('plain-claude-button')).toBeHidden();
        await head.getByTestId('create-menu-caret').tap();
        const plainEntry = page.getByTestId('create-menu-item-new-plain');
        await expect(plainEntry).toBeInViewport({ ratio: 0.95 });
        await plainEntry.tap({ trial: true });
        await capture('tablet create menu');
        await plainEntry.tap();
        const plainForm = page.getByTestId('new-issue-modal-new-plain');
        await expect(plainForm).toBeVisible();
        await plainForm.getByTestId('new-issue-modal-close').tap();
        await expect(plainForm).toBeHidden();
        const headerGrade = head.getByTestId(`compliance-grade-${board.project.projectId}`);
        await expect(headerGrade).toHaveCount(0);
        await head.getByRole('button', { name: 'View and filters' }).tap();
        const sheet = page.getByTestId('board-filter-sheet');
        const grade = sheet.getByRole('button', { name: /Compliance grade A/ });
        await expect(grade).toBeVisible();
        await capture('tablet grade sheet');
        await grade.tap();
        const details = page.getByTestId('compliance-detail-modal');
        await expect(details).toContainText('Synthetic grade details');
        await capture('tablet grade report');
        await details.getByRole('button', { name: 'Close', exact: true }).tap();
        await expect(details).toHaveCount(0);
        await expect(grade).toBeFocused();
        await grade.tap();
        await expect(details).toBeVisible();
        await page.setViewportSize({ width: 1024, height: 768 });
        await expect(sheet).toBeHidden();
        await expect(headerGrade).toBeVisible();
        await expect(details).toContainText('Synthetic grade details');
        await capture('tablet grade report rotated');
        await details.getByRole('button', { name: 'Close', exact: true }).tap();
        await expect(headerGrade).toBeFocused();
        await headerGrade.tap();
        await expect(details).toBeVisible();
        await page.setViewportSize(viewport);
        // The report makes the header inert until it closes; wait for the
        // replacement trigger in the DOM, not yet in the accessibility tree.
        const viewFilters = head.getByRole('button', { name: 'View and filters', includeHidden: true });
        await expect(viewFilters).toBeVisible();
        await expect(details).toContainText('Synthetic grade details');
        await details.getByRole('button', { name: 'Close', exact: true }).tap();
        await expect(viewFilters).toBeFocused();
        await expect(input).toBeVisible();

        await viewFilters.press('Enter');
        await expect(sheet).toBeVisible();
        await page.setViewportSize({ width: 1024, height: 768 });
        await expect(sheet).toBeHidden();
        await expect(head.getByTestId('view-toggle-board')).toBeFocused();
        await page.setViewportSize(viewport);
        await viewFilters.tap();
        await grade.tap();
        await expect(details).toBeVisible();
        await page.setViewportSize({ width: 550, height: 1024 });
        await expect(page.locator('html')).toHaveAttribute('data-width', 'compact');
        await expect(details).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(details).toBeHidden();
        await expect(input).toBeFocused();
        await page.setViewportSize(viewport);
      }
      await head.getByRole('button', { name: 'Close search' }).tap();
      await expect(input).toBeHidden();
      await expect(toggle).toBeFocused();
    } finally {
      await cdp.detach();
      await cleanupBoard(request, board);
    }
  });
});

test.describe('Board search with a long create action', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
  test('a custom label keeps its accessible name without pushing out the create menu', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'Synthetic project');
    const label = 'A custom create action with a deliberately long descriptive name that cannot fit in the header';
    try {
      await page.route(`**/api/external/projects/${board.project.projectId}/actions`, async route => {
        const response = await route.fetch();
        const result = await response.json();
        const actions = result.actions.map((action: { id: string }) => action.id === 'new-plain' ? action : { ...action, label });
        await route.fulfill({ response, json: { ...result, actions, preview: { ...result.preview, enabled: true } } });
      });
      await page.goto('/');
      const sidebar = page.getByTestId('sidebar-inline');
      const collapse = sidebar.getByRole('button', { name: 'Collapse sidebar' });
      if (await collapse.isVisible()) await collapse.tap();
      await expect(sidebar).toHaveAttribute('data-railed', 'true');
      const head = page.getByTestId('task-board-header');
      await expect(head.getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect(head.getByTestId('preview-button')).toBeVisible();
      const open = await sampleTabletHeader(head, async () => {
        await head.getByTestId('board-search-input-toggle').tap();
      });
      expect(open.heights).toEqual([92]);
      expect(open.issues).toEqual([]);
      await head.getByTestId('create-menu-caret').tap();
      await expect(page.getByTestId('create-menu-dropdown')).toBeVisible();
      await expect(head.getByTestId('board-search-input')).toBeVisible();
    } finally {
      await cleanupBoard(request, board);
    }
  });
});
