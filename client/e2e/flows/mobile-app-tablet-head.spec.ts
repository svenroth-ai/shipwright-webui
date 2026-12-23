import { expect, test, type Page } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { seedCampaigns } from '../helpers/campaign-fixture';
import { cleanupProject } from '../helpers/fixtures';
import { apiUrl } from '../helpers/env';
import { touchSwipe } from '../helpers/inbox-swipe';
import { CRIT, HIGH, seedTriageDevices } from '../helpers/triage-devices-fixture';
import { DESKTOP, PHONE, TABLET, TABLET_WIDE } from '../helpers/motion-measure';
import { sampleTabletHeader } from '../helpers/tablet-header-geometry';
import { touchOf } from "../helpers/touch-area";

async function record(page: Page, name: string) {
  const output = process.env.TABLET_HEAD_SHOTS;
  if (output) await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' });
}

const routes = [
  { label: 'board', head: 'task-board-header', search: 'board-search-input' },
  { label: 'triage', head: 'triage-header', search: 'triage-search' },
  { label: 'log', head: 'ships-log-header', search: 'shipslog-iterate-search' },
];

test.describe('820 touch', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });

  for (const route of routes) {
    test(`${route.label}: the header stays on one row with search closed and open`, async ({ page, request }) => {
      const board = await seedBoard(page, request, 'A longer synthetic project name to check title truncation');
      const triage = route.label === 'triage' ? await seedTriageDevices(request) : [];
      const errors: string[] = [];
      const failedResponses: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('response', (response) => {
        if (response.status() >= 400) {
          const { pathname } = new URL(response.url());
          failedResponses.push(`${response.request().method()} ${pathname}: ${response.status()}`);
        }
      });
      try {
        // The disposable stack has no Leadwright install by default. Exercise a
        // valid empty org without changing shared state or ignoring console errors.
        await page.route('**/api/org/org-chart', (route) => route.fulfill({
          json: { version: 1, po: 'you', leads: {} },
        }));
        const url = route.label === 'board' ? '/' : route.label === 'triage' ? '/triage' : `/projects/${board.project.projectId}/log`;
        await page.goto(url);
        const head = page.getByTestId(route.head);
        await expect(head).toBeVisible();
        await expect(head).toHaveAttribute('data-single-row', 'true');
        if (route.label === 'triage') {
          const picker = head.getByTestId('project-filter-dropdown');
          await picker.tap();
          await page.getByTestId(`project-filter-dropdown-item-${board.project.projectId}`).tap();
          await expect(picker).toContainText('A longer synthetic project name');
        }
        const searchToggle = head.getByTestId(`${route.search}-toggle`);
        const expectRightAligned = async () => {
          if (route.label === 'log') return;
          await expect.poll(async () => {
            const [bar, toggle] = await Promise.all([head.boundingBox(), searchToggle.boundingBox()]);
            return bar && toggle ? Math.round(bar.x + bar.width - toggle.x - toggle.width) : null;
          }).toBe(32);
        };
        const closed = await sampleTabletHeader(head);
        await expectRightAligned();
        // design-check A7: every icon tool of the tablet title bar wears the one boxed form
        const tools = route.label === 'log'
          ? [head.getByTestId(`${route.search}-toggle`)]
          : [head.getByRole('button', { name: 'View and filters' }), head.getByTestId(`${route.search}-toggle`)];
        if (route.label === 'triage') tools.push(head.getByTestId('triage-legend-button'));
        for (const tool of tools) {
          expect(await tool.evaluate((el) => {
            const style = getComputedStyle(el);
            return parseFloat(style.borderTopWidth) > 0 && style.borderTopColor !== 'rgba(0, 0, 0, 0)';
          }), 'icon tools of the tablet title bar are boxed').toBe(true);
          const touch = await touchOf(tool);
          expect(touch.h, 'drawn at the mouse size').toBe(36);
          expect(touch.areaH, 'touch size').toBeGreaterThanOrEqual(44);
        }
        await record(page, `820-${route.label}`);
        const open = await sampleTabletHeader(head, () => searchToggle.tap());
        const field = page.getByTestId(route.search);
        await expect(field).toBeFocused();
        expect((await field.boundingBox())!.width, 'space to read a short search term').toBeGreaterThanOrEqual(96);
        if (route.label === 'log') {
          expect((await head.locator('.sl-title-name').boundingBox())!.width, 'space to read the beginning of the project name').toBeGreaterThanOrEqual(64);
        }
        await expectRightAligned();
        await record(page, `820-${route.label}-search`);
        await test.info().attach('header geometry', { contentType: 'application/json', body: JSON.stringify({ closed, open }) });
        expect.soft(closed.heights).toHaveLength(1);
        expect.soft(open.heights).toEqual(closed.heights);
        expect.soft(closed.issues).toEqual([]);
        expect.soft(open.issues).toEqual([]);
        await page.getByTestId(route.search).press('Escape');
        await expect(page.getByTestId(`${route.search}-toggle`)).toBeFocused();
        expect(errors, `Failed responses: ${failedResponses.join('; ') || '(none observed)'}`).toEqual([]);
      } finally {
        for (const project of triage) await cleanupProject(request, project);
        await cleanupBoard(request, board);
      }
    });
  }

  test('board: narrow touch has the shared sheet and visible controls to reach all columns', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'Tablet column fixture');
    try {
      seedCampaigns(board.project.path, [{ slug: 'tablet-demo', status: 'active', total: 3, done: 1 }]);
      await page.goto('/');
      const campaign = page.getByTestId('campaign-strip-tablet-demo-toggle');
      await expect(campaign).toBeVisible();
      const rail = page.getByTestId('task-board-columns');
      await expect(rail).toBeVisible();
      const width = await page.getByTestId('column-draft').evaluate((el) => el.getBoundingClientRect().width);
      expect(width).toBeGreaterThanOrEqual(275);
      expect(width).toBeLessThanOrEqual(300);
      const pages = page.getByTestId('board-column-pages');
      const back = pages.getByRole('button', { name: 'Backlog' });
      const progress = pages.getByRole('button', { name: 'In progress' });
      const done = pages.getByRole('button', { name: 'Done' });
      const card = page.getByTestId(`task-card-${board.task.taskId}`);
      const title = 'Review the draft report and update the branching instruction';
      expect(title).toHaveLength(60);
      expect((await request.patch(apiUrl(`/api/external/tasks/${board.task.taskId}`), { data: { title, tags: ['synthetic'] } })).ok()).toBe(true);
      await expect(card.locator('.task-card-title')).toHaveText(title);
      const titleGeometry = await card.locator('.task-card-title').evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const box = el.getBoundingClientRect();
        const rects = Array.from(text.getClientRects());
        return {
          lines: new Set(rects.map(rect => rect.top)).size,
          fullyVisible: rects.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
            rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1),
        };
      });
      expect(titleGeometry.lines).toBeGreaterThan(1);
      expect(titleGeometry.lines).toBeLessThanOrEqual(3);
      expect(titleGeometry.fullyVisible).toBe(true);
      const writes: string[] = [];
      page.on('request', (req) => { if (req.method() !== 'GET' && req.url().includes('/api/external/tasks/')) writes.push(req.method()); });
      const url = page.url();
      const draggable = page.getByTestId(`task-card-draggable-${board.task.taskId}`);
      let heldOpacity: string | undefined;
      await touchSwipe(page, card, -112, undefined, async () => {
        // Stay still beyond the 200 ms touch drag activation delay before swiping.
        await new Promise<void>((resolve) => setTimeout(resolve, 300));
        heldOpacity = await draggable.evaluate((el) => getComputedStyle(el).opacity);
      });
      await expect(progress).toHaveAttribute('aria-current', 'true');
      expect(heldOpacity, 'pressing before a swipe does not lift the card into a drag').toBe('1');
      await touchSwipe(page, rail, -112);
      await expect(done).toHaveAttribute('aria-current', 'true');
      await expect(page.getByTestId('column-done')).toBeInViewport({ ratio: 0.98 });
      await expect(page).toHaveURL(url);
      expect(writes).toEqual([]);
      await back.tap();
      await expect(back).toHaveAttribute('aria-current', 'true');
      await expect(page.getByTestId('column-draft')).toBeInViewport({ ratio: 0.98 });
      await back.focus();
      await page.keyboard.press('Tab');
      await expect(progress).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(progress).toHaveAttribute('aria-current', 'true');
      await page.keyboard.press('Tab');
      await expect(done).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(done).toHaveAttribute('aria-current', 'true');
      const trigger = page.getByRole('button', { name: 'View and filters' });
      await trigger.tap();
      const sheet = page.getByTestId('board-filter-sheet');
      await expect(sheet).toBeVisible();
      for (const name of ['Session state', 'Task state', 'Tags', 'Lanes']) await expect(sheet.getByRole('group', { name, exact: true })).toBeVisible();
      const hideCampaigns = sheet.getByTestId('filter-sheet-hide-campaigns');
      const tagged = sheet.getByTestId('filter-sheet-tag-synthetic');
      await tagged.tap();
      await hideCampaigns.tap();
      await sheet.getByTestId('filter-sheet-done').tap();
      await expect(campaign).toHaveCount(0);
      await trigger.tap();
      await expect(hideCampaigns).toBeChecked();
      await sheet.getByTestId('filter-sheet-show-all-lanes').tap();
      await expect(hideCampaigns).not.toBeChecked();
      await expect(tagged).toBeChecked();
      await sheet.getByTestId('filter-sheet-done').tap();
      await expect(campaign).toBeVisible();
      await trigger.tap();
      await sheet.getByRole('radio', { name: 'Compact' }).tap();
      await expect(sheet.getByRole('radio', { name: 'Compact' })).toHaveAttribute('aria-checked', 'true');
      await sheet.getByRole('radio', { name: 'List' }).tap();
      await sheet.getByTestId('filter-sheet-done').tap();
      await expect(trigger).toBeFocused();
      await expect(page.getByTestId('task-list-scroller')).toBeVisible();
      await trigger.tap();
      await expect(sheet.getByTestId('filter-sheet-tag-synthetic')).toHaveAttribute('aria-checked', 'true');
      await record(page, '820-board-sheet');
      await sheet.getByRole('radio', { name: 'Board' }).tap();
      await sheet.getByTestId('filter-sheet-done').tap();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(TABLET.width);

      // Paging does not replace the explicit way to move a card.
      const { taskId } = board.task;
      await page.getByTestId(`task-card-menu-${taskId}`).tap();
      await page.getByTestId(`task-card-movecol-trigger-${taskId}`).tap();
      await page.getByTestId(`task-card-movecol-in_progress-${taskId}`).press('Enter');
      await expect(page.getByTestId('column-in-progress').getByTestId(`task-card-${taskId}`)).toHaveCount(1);
    } finally {
      await cleanupBoard(request, board);
    }
  });

  test('triage: narrow touch has the shared sheet and a readable severity legend below its trigger', async ({ page, request }) => {
    const projects = await seedTriageDevices(request);
    try {
      await page.goto('/triage');
      await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible();
      await expect.soft(page.getByTestId('triage-view-button')).toBeVisible({ timeout: 1000 });
      const trigger = page.getByTestId('triage-legend-button');
      await trigger.tap();
      const legend = page.getByTestId('triage-legend-popover');
      await expect(legend).toBeVisible();
      await expect.poll(async () => (await legend.boundingBox())!.y - (await trigger.boundingBox())!.y - (await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(0);
      expect(await legend.getByText('Critical', { exact: false }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      await record(page, '820-triage-legend');
      await page.keyboard.press('Escape');
      const sheetTrigger = page.getByTestId('triage-view-button');
      await sheetTrigger.tap();
      const sheet = page.getByTestId('triage-view-sheet');
      await expect(sheet.getByTestId('triage-sort-primary-key')).toHaveValue('severity');
      await expect(sheet.getByTestId('triage-sort-secondary-key')).toBeVisible();
      const critical = page.getByTestId(`triage-item-${CRIT}`);
      const high = page.getByTestId(`triage-item-${HIGH}`);
      const criticalBeforeHigh = async () => (await critical.boundingBox())!.y < (await high.boundingBox())!.y;
      await expect.poll(criticalBeforeHigh).toBe(true);
      await sheet.getByTestId('triage-sort-primary-dir').tap();
      await sheet.getByRole('button', { name: 'Done', exact: true }).tap();
      await expect.poll(criticalBeforeHigh).toBe(false);
      await sheetTrigger.tap();
      await sheet.getByTestId('triage-group-severity').tap();
      await expect(sheet.getByTestId('triage-group-severity')).toHaveAttribute('aria-pressed', 'true');
      await sheet.getByRole('radio', { name: 'Compact' }).tap();
      await expect(sheet.getByRole('radio', { name: 'Compact' })).toHaveAttribute('aria-checked', 'true');
      await sheet.getByTestId('triage-filter-severities-critical').tap();
      await expect(sheet.getByTestId('triage-filter-severities-critical')).toHaveAttribute('aria-checked', 'true');
      await record(page, '820-triage-sheet');
      await sheet.getByRole('button', { name: 'Done', exact: true }).tap();
      await expect(sheetTrigger).toBeFocused();
      await expect(critical).toBeVisible();
      await expect(high).toHaveCount(0);
    } finally {
      for (const project of projects) await cleanupProject(request, project);
    }
  });
});

const NARROW_LANDSCAPE = { width: 820, height: 600 };
for (const viewport of [PHONE, NARROW_LANDSCAPE, TABLET_WIDE, DESKTOP]) {
  const narrowLandscape = viewport === NARROW_LANDSCAPE;
  test.describe(`${viewport.width}×${viewport.height}: header arrangement`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport, hasTouch: viewport !== DESKTOP, isMobile: viewport !== DESKTOP });
    test(narrowLandscape ? 'narrow landscape keeps tools in one row and columns side by side' : viewport === PHONE ? 'phone keeps its compact controls' : 'board and triage keep exposed tools', async ({ page, request }) => {
      const board = await seedBoard(page, request, 'Wide header fixture');
      const triage = await seedTriageDevices(request);
      const captureSize = viewport === NARROW_LANDSCAPE ? '820-landscape' : viewport.width;
      try {
        await page.goto('/');
        await expect(page.getByTestId(viewport === PHONE ? 'phone-board-pane' : 'task-board-columns')).toBeVisible();
        const boardHead = page.getByTestId('task-board-header');
        if (narrowLandscape) {
          await expect(boardHead).toHaveAttribute('data-single-row', 'true');
          await expect(boardHead.getByRole('button', { name: 'View and filters' })).toBeVisible();
        } else if (viewport !== PHONE) await expect(boardHead.locator('.page-head-tools')).toBeVisible();
        await expect(page.getByTestId('board-column-pages')).toHaveCount(0);
        await record(page, `${captureSize}-board`);
        await page.goto('/triage');
        await expect(page.getByTestId(`triage-item-${CRIT}`)).toBeVisible();
        if (viewport === PHONE || narrowLandscape) await expect(page.getByTestId('triage-view-button')).toBeVisible();
        else {
          await expect(page.getByTestId('triage-header').locator('.page-head-tools')).toBeVisible();
          await expect(page.getByTestId('triage-view-button')).toHaveCount(0);
        }
        await record(page, `${captureSize}-triage`);
        await page.goto(`/projects/${board.project.projectId}/log`);
        await expect(page.getByTestId('shipslog-promptbox-input')).toBeVisible();
        await record(page, `${captureSize}-log`);
      } finally {
        for (const project of triage) await cleanupProject(request, project);
        await cleanupBoard(request, board);
      }
    });
  });
}
