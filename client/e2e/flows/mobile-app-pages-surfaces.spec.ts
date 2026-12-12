import { expect, test, type Locator } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { captureUnit3 } from '../helpers/unit3-capture';

const profiles = [[390, 844, true], [820, 1180, true], [1180, 820, false], [1180, 820, true], [1440, 900, false]] as const;
const sections = ['reminder-mail', 'task-states', 'terminal', 'standalone-view', 'codex', 'stack-profiles', 'actions'];

async function contrast(node: Locator) {
  return node.evaluate(el => {
    const style = getComputedStyle(el);
    const luminance = (rgb: string) => {
      const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(rgb);
      if (!channels) throw new Error(`Expected an opaque sRGB color, received ${rgb}`);
      return channels.slice(1).map(Number).map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    };
    let bg = el;
    while (getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)' && bg.parentElement) bg = bg.parentElement;
    const a = luminance(style.color), b = luminance(getComputedStyle(bg).backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

for (const [width, height, touch] of profiles) {
  test.describe(`${width}px ${touch ? 'touch' : 'mouse'}`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

    test('Empty Inbox and Triage remain legible on the same solid panel', async ({ page, request }) => {
      const board = await seedBoard(page, request, 'Surface fixture');
      try {
        const backgrounds = [];
        for (const [url, testId] of [['/inbox', 'inbox-empty'], ['/triage', 'triage-empty-state']] as const) {
          await page.goto(url);
          const panel = page.getByTestId(testId);
          await expect(panel).toBeVisible();
          await captureUnit3(page, `${url.slice(1)}-empty`);
          backgrounds.push(await panel.evaluate(el => getComputedStyle(el).backgroundColor));
          const copy = url === '/inbox' ? await panel.locator('p, p span, button').all() : [panel];
          expect(copy.length).toBeGreaterThan(0);
          for (const text of copy) {
            expect(await contrast(text), await text.innerText()).toBeGreaterThanOrEqual(4.5);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        }
        expect(backgrounds[0]).toBe(backgrounds[1]);
        expect(backgrounds[0]).toBe('rgb(41, 37, 36)');
      } finally { await cleanupBoard(request, board); }
    });

    test('More header has no painted frame', async ({ page }) => {
      await page.goto('/more');
      const band = page.getByTestId('more-band');
      await expect(band).toHaveCSS('border-top-width', '0px');
      await expect(band).toHaveCSS('background-repeat', 'no-repeat, no-repeat');
      if (width === 390) {
        const captions = page.getByTestId('more-page').getByRole('heading', { level: 2 });
        await expect(captions).toHaveText(['Workspace', 'App']);
        for (const label of await captions.all()) expect(await contrast(label)).toBeGreaterThanOrEqual(4.5);
      }
      await captureUnit3(page, 'more');
    });

    if (width > 390) {
      test('task detail marks the Board as current', async ({ page, request }) => {
        const board = await seedBoard(page, request, 'Navigation fixture');
        try {
          await page.goto(`/tasks/${board.task.taskId}`);
          await expect(page.getByTestId('task-detail-page')).toBeVisible();
          await expect(page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]')).toHaveAttribute('aria-current', 'page');
        } finally { await cleanupBoard(request, board); }
      });
    } else {
      test('phone Board shows readable empty columns and session names instead of internal IDs', async ({ page, request }) => {
        const board = await seedBoard(page, request, 'Board labels fixture');
        try {
          await page.goto('/');
          const draftBadge = page.getByTestId('phone-board-pane').getByTestId('session-state');
          await expect(draftBadge).toHaveText('Draft');
          const draftLabel = await draftBadge.innerText();
          await page.getByTestId('phone-board-columns').getByRole('radio', { name: /In progress/i }).tap();
          const empty = page.getByTestId('phone-board-pane').getByText('Nothing here yet');
          await expect(empty).toBeVisible();
          expect(await empty.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
          expect(await contrast(empty)).toBeGreaterThanOrEqual(4.5);
          await page.getByTestId('phone-board-filter').tap();
          const states = page.getByRole('group', { name: 'Session state' });
          await expect(states.locator('.filter-label')).toHaveText([
            'All', draftLabel, 'Awaiting launch', 'In progress', 'Idle', 'Done', 'Launch failed', 'JSONL missing',
          ]);
          await states.getByRole('checkbox', { name: /^draft\b/i }).tap();
          await expect(states.getByRole('checkbox', { name: /^draft\b/i })).toHaveAttribute('aria-checked', 'true');
        } finally { await cleanupBoard(request, board); }
      });

      test('both loading headers omit numeric counts while their requests are pending', async ({ page, request }) => {
        const fixture = await seedBoard(page, request, 'Loading fixture');
        try {
          for (const [url, api, count] of [['/inbox', '**/api/external/inbox', 'inbox-header-count'], ['/triage', `**/api/triage/${fixture.project.projectId}`, 'triage-header-count']] as const) {
            let release!: () => void;
            const hold = new Promise<void>(resolve => { release = resolve; });
            await page.route(api, async route => { await hold; await route.continue(); });
            try {
              const sent = page.waitForRequest(api);
              await page.goto(url);
              await sent;
              await expect(page.getByTestId(count)).toContainText('–');
              await expect(page.getByTestId(count)).not.toContainText(/\d/);
            } finally { release(); }
          }
        } finally { await cleanupBoard(request, fixture); }
      });

      test('compact route grounds are solid and the warning arrow stays with its text', async ({ page }) => {
        await page.route('**/api/diagnostics', async route => {
          const response = await route.fetch();
          const body = await response.json();
          await route.fulfill({ response, json: { ...body, claudeCli: { ...body.claudeCli, raw: '2.0.0 (Claude Code)', supported: false } } });
        });
        for (const [path, testId] of [['/settings', 'settings-page'], ...sections.map(s => [`/settings/${s}`, 'settings-page']), ['/diagnostics', 'diagnostics-page'], ['/more', 'more-page']]) {
          await page.goto(path!);
          await expect(page.getByTestId(testId!)).toHaveCSS('background-color', 'rgb(237, 234, 231)');
          if (path !== '/more') await captureUnit3(page, path!.slice(1).replace('/', '-'));
        }
        const link = page.getByTestId('diagnostics-banner').getByRole('link');
        await expect(link).toBeVisible();
        expect(await link.evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map(r => r.y)).size;
        })).toBe(1);
      });
    }
  });
}
