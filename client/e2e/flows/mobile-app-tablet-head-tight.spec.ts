import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { sampleTabletHeader } from '../helpers/tablet-header-geometry';

test.describe('390 touch with a long Ship’s Log title', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });

  test('the title never reaches the search controls', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'A longer synthetic project name for the phone');
    try {
      await page.goto(`/projects/${board.project.projectId}/log`);
      const head = page.getByTestId('ships-log-header');
      const name = head.locator('.sl-title-name');
      const toggle = head.getByTestId('shipslog-iterate-search-toggle');
      await expect(name).toHaveText(board.project.name);
      await expect(toggle).toBeInViewport({ ratio: 0.98 });
      const [titleBox, searchBox] = await Promise.all([name.boundingBox(), toggle.boundingBox()]);
      expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(searchBox!.x - 8);
    } finally {
      await cleanupBoard(request, board);
    }
  });
});

const cases = [
  { label: 'Board', head: 'task-board-header', search: 'board-search-input', route: () => '/' },
  { label: 'Triage', head: 'triage-header', search: 'triage-search', route: () => '/triage' },
  { label: "Ship's Log", head: 'ships-log-header', search: 'shipslog-iterate-search', route: (id: string) => `/projects/${id}/log` },
];

for (const height of [600, 1180]) {
  test.describe(`820×${height} touch with expanded navigation`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport: { width: 820, height }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });
    for (const fixture of cases) {
      test(`${fixture.label} retains the title, actions and a usable search in one row`, async ({ page, request }) => {
        const board = await seedBoard(page, request, 'A longer synthetic project name for the tight tablet header');
        try {
          await page.route('**/api/org/org-chart', (route) => route.fulfill({ json: { version: 1, po: 'you', leads: {} } }));
          await page.goto(fixture.route(board.project.projectId));
          const sidebar = page.getByTestId('sidebar-inline');
          const expand = sidebar.getByRole('button', { name: 'Expand sidebar' });
          if (await expand.isVisible()) await expand.tap();
          await expect(sidebar).toHaveAttribute('data-railed', 'false');
          const head = page.getByTestId(fixture.head);
          const search = head.getByTestId(fixture.search);
          const closed = await sampleTabletHeader(head);
          if (fixture.label === "Ship's Log") {
            expect.soft((await head.locator('.sl-title-name').boundingBox())!.width, 'space to identify the project before opening Log search').toBeGreaterThanOrEqual(160);
          }
          const opening = await sampleTabletHeader(head, async () => {
            await head.getByTestId(`${fixture.search}-toggle`).tap();
            await expect(search).toBeFocused();
            await search.fill('sample');
          });
          const picker = head.getByTestId('project-filter-dropdown');
          const projectName = picker.locator('.truncate');
          if (fixture.label === 'Triage') {
            await expect(projectName).toHaveText('All projects');
            expect.soft(await projectName.evaluate(el => el.scrollWidth - el.clientWidth), 'All projects is readable in full').toBeLessThanOrEqual(1);
            expect.soft(await head.getByRole('heading', { level: 1 }).evaluate(el => {
              const range = document.createRange();
              range.selectNode(el.firstChild!);
              return range.getBoundingClientRect().right - el.getBoundingClientRect().right;
            }), 'the Triage title is readable in full').toBeLessThanOrEqual(1);
            await picker.tap();
            await page.getByTestId(`project-filter-dropdown-item-${board.project.projectId}`).tap();
          }
          if (fixture.label !== "Ship's Log") {
            await expect(projectName).toHaveText(board.project.name);
            expect.soft((await projectName.boundingBox())!.width, 'space for a recognisable project name').toBeGreaterThanOrEqual(64);
          }
          const open = await sampleTabletHeader(head);
          await test.info().attach('tight header geometry', { contentType: 'application/json', body: JSON.stringify({ closed, opening, open }) });
          expect.soft(opening.heights).toEqual(closed.heights);
          expect.soft(opening.issues).toEqual([]);
          expect.soft((await search.boundingBox())!.width).toBeGreaterThanOrEqual(96);
          expect.soft(closed.heights).toHaveLength(1);
          expect.soft(open.heights).toEqual(closed.heights);
          expect.soft(closed.issues).toEqual([]);
          expect.soft(open.issues).toEqual([]);
          if (fixture.label === "Ship's Log") {
            const title = head.getByRole('heading', { level: 1 });
            expect.soft(await title.evaluate((element) => {
              const pill = element.querySelector('.sl-title-pill')!;
              const bounds = element.getBoundingClientRect();
              const text = pill.getBoundingClientRect();
              return text.width > 0 && text.left >= bounds.left && text.right <= bounds.right + 1;
            }), 'Ship’s Log label is not clipped').toBe(true);
            const name = title.locator('.sl-title-name');
            await expect(name).toHaveText(board.project.name);
            const identity = 'A longer synthetic project name';
            expect(board.project.name.startsWith(identity)).toBe(true);
            expect(await name.evaluate((el, length) => {
              const range = document.createRange();
              range.setStart(el.firstChild!, 0);
              range.setEnd(el.firstChild!, length);
              const box = el.getBoundingClientRect();
              return [...range.getClientRects()].every(rect => rect.width > 0 && rect.left >= box.left - 1 &&
                rect.right <= box.right + 1 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1);
            }, identity.length), 'identifying words are readable beside the Log search').toBe(true);
            await expect(head.getByTestId('shipslog-create-trigger')).toBeInViewport({ ratio: 0.98 });
            await expect(head.getByTestId('ships-log-open-board')).toBeInViewport({ ratio: 0.98 });
          } else {
            await expect(head.getByRole('button', { name: 'View and filters' })).toBeInViewport({ ratio: 0.98 });
            await expect(head.getByTestId(`${fixture.search}-toggle`)).toBeHidden();
          }
          if (height === 600) {
            await head.getByRole('button', { name: 'Close search' }).tap();
          } else {
            await search.press('Escape');
          }
          await expect(search).toHaveCount(0);
          await expect(head.getByTestId(`${fixture.search}-toggle`)).toBeFocused();
        } finally {
          await cleanupBoard(request, board);
        }
      });
    }
  });
}
