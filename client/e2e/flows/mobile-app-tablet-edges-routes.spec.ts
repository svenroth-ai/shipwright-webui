import { expect, test } from '@playwright/test';
import { cleanupProject, cleanupTaskCwd, seedProject, seedTask, type SeededTask } from '../helpers/fixtures';
import { PHONE, TABLET, TABLET_WIDE } from '../helpers/motion-measure';
import { BOTTOM_INSET, SIDE_INSET, TOP_INSET, clearOfEdges, revealByScrolling } from '../helpers/safe-edge-geometry';
import { seedTriage } from '../helpers/triage-devices-fixture';

for (const viewport of [PHONE, TABLET, TABLET_WIDE]) {
  test.describe(`touch ${viewport.width}: route edge geometry`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } });
    for (const route of ['Triage', 'Ship’s Log']) {
      test(`${route} keeps its first and last controls clear after scrolling and turning`, async ({ page, request }) => {
        const triage = route === 'Triage';
        const project = await seedProject(request, { name: 'Synthetic route edge fixture', adopted: triage });
        const tasks: SeededTask[] = [];
        const cdp = await page.context().newCDPSession(page);
        try {
          if (triage) {
            seedTriage(project, Array.from({ length: 24 }, (_, i) => ({
              id: `trg-4ed9${i.toString(16).padStart(4, '0')}`, title: `Synthetic finding ${i + 1}`,
            })));
          } else {
            for (let i = 0; i < 12; i++) {
              tasks.push(await seedTask(request, { projectId: project.projectId, title: `Synthetic session ${i + 1}` }));
            }
          }
          await page.route('**/api/org/org-chart', (route) => route.fulfill({ json: { version: 1, po: 'you', leads: {} } }));
          await page.goto(triage ? '/triage' : `/projects/${project.projectId}/log`);
          const search = page.getByTestId(triage ? 'triage-search-toggle' : 'shipslog-iterate-search-toggle');
          const rows = page.getByTestId(triage ? /^triage-item-trg-4ed9[0-9a-f]{4}-title$/ : /^shipslog-session-/);
          await expect(rows).toHaveCount(triage ? 24 : 12);
          for (const size of [viewport, { width: viewport.height, height: viewport.width }]) {
            const side = size.width > size.height ? SIDE_INSET : 0;
            await page.setViewportSize(size);
            await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: TOP_INSET, bottom: BOTTOM_INSET, left: side, right: side } });
            await expect(page.locator('.app-shell')).toHaveCSS('padding-top', `${TOP_INSET}px`);
            await clearOfEdges(search, size.width, size.height, side);
            const tail = rows.last();
            await revealByScrolling(tail);
            await clearOfEdges(tail, size.width, size.height, side);
            await clearOfEdges(search, size.width, size.height, side);
            expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
          }
        } finally {
          await cdp.detach();
          for (const task of tasks) await cleanupTaskCwd(request, task);
          await cleanupProject(request, project);
        }
      });
    }
  });
}
