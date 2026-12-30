import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { cleanupProject } from '../helpers/fixtures';
import { mockInbox } from '../helpers/inbox-fixture';
import { guardedLeadsRoot, removeLeadsPath } from '../helpers/leads-home-guard';
import { LEADWRIGHT_STATE_FILE, leadwrightStateJson } from '../helpers/leadwright-state';
import { HIGH, seedTriageDevices } from '../helpers/triage-devices-fixture';
import { open as openTriage } from '../helpers/triage-devices-page';
import { captureUnit3 } from '../helpers/unit3-capture';

async function assertLabels(page: Page, selector: string) {
  const labels = page.getByRole('dialog').last().locator(selector);
  await expect(labels.first()).toBeVisible();
  for (const label of await labels.all()) {
    await expect(label).toHaveCSS('font-size', '16px');
    await expect(label).toHaveCSS('font-weight', '500');
    await expect(label).toHaveCSS('text-transform', 'none');
  }
}

async function assertFooter(page: Page, footer: string) {
  const sheet = page.getByRole('dialog').last();
  await expect(sheet.locator('.sw-sheet-grab')).toBeVisible();
  const buttons = sheet.locator(footer).getByRole('button');
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toBeInViewport({ ratio: 1 });
  await expect(buttons.last()).toBeInViewport({ ratio: 1 });
  const [left, right] = await buttons.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
  const bounds = await sheet.locator(footer).evaluate(el => {
    const { left, right } = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return {
      left: left + parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth),
      right: right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth),
      gap: parseFloat(css.columnGap) || 0,
    };
  });
  expect(Math.abs(left.left - bounds.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(right.right - bounds.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(right.left - left.right - bounds.gap)).toBeLessThanOrEqual(1);
  for (const box of [left, right]) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(140);
    expect(box.bottom).toBeLessThanOrEqual(845);
  }
  expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(4);
  expect(Math.abs(left.top - right.top)).toBeLessThanOrEqual(1);
  if (process.env.UNIT3_SHOTS) {
    const title = await sheet.getByRole('heading').first().innerText();
    await captureUnit3(page, `form-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
}

test.describe('Compact form sheets', { tag: ['@FR-01.38'] }, () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

  test('Inbox decline and reminder share the phone footer pattern', async ({ page }) => {
    const writes = await mockInbox(page);
    await page.goto('/inbox');
    await page.getByTestId('inbox-row-item-1-more').click();
    await page.getByRole('dialog').last().getByRole('button', { name: /Decline/ }).click();
    await assertLabels(page, '.decline-fields label');
    await assertFooter(page, '.decline-bar');
    await page.getByTestId('inbox-new-reminder').click();
    await assertLabels(page, '.sw-field-label');
    await assertFooter(page, 'form > :last-child');
    expect(writes).toEqual([]);
  });

  test('Triage form variants keep both actions and consistent labels', async ({ page, request }) => {
    const projects = await seedTriageDevices(request);
    try {
      await openTriage(page);
      for (const [action, footer] of [['Promote', '.triage-dlg-foot'], ['Dismiss…', '.triage-dlg-foot'], ['Edit title and severity', 'form > :last-child'], ['Fix now', 'form > :last-child']] as const) {
        await page.getByTestId(`triage-row-${HIGH}-more`).click();
        await page.getByRole('dialog').last().getByRole('button', { name: action, exact: true }).click();
        await assertLabels(page, action === 'Promote' ? '.triage-promote-fields label > span' : 'label:not(.sw-switch-row)');
        await assertFooter(page, footer);
      }
    } finally { for (const project of projects) await cleanupProject(request, project); }
  });

  test('Project settings, plan, and removal share the phone footer pattern', async ({ page, request }) => {
    const board = await seedBoard(page, request, 'Project sheet fixture');
    const id = board.project.projectId;
    try {
      await page.goto('/projects');
      await page.getByTestId(`projects-settings-${id}`).click();
      const selected = page.getByTestId('project-color-picker').getByRole('button').nth(1);
      await selected.click();
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      await expect(selected).toHaveCSS('border-top-width', '2px');
      await assertLabels(page, '.ps-label, [data-testid="project-color-picker"] > label');
      await assertFooter(page, '.ps-foot');
      await page.getByTestId(`projects-delete-${id}`).click();
      const removal = page.getByTestId('project-remove-dialog');
      await expect(removal.locator('label')).toHaveCount(0);
      await expect(removal.getByText('Remove "Project sheet fixture" from the WebUI?')).toBeVisible();
      await assertFooter(page, '.ps-foot');
      await page.goto(`/projects/${id}/log`);
      await page.getByTestId('shipslog-promptbox-input').fill('Review the synthetic fixture');
      await page.getByTestId('shipslog-promptbox-plan').click();
      await assertLabels(page, '.sl-plan-body dt');
      const start = page.getByRole('button', { name: 'Start iterate', exact: true });
      await expect(start).toBeVisible();
      expect(await start.evaluate(button => {
        const bounds = button.getBoundingClientRect();
        const icon = button.querySelector('svg')!.getBoundingClientRect();
        const label = button.querySelector('span')!.getBoundingClientRect();
        return icon.width >= 16 && icon.left >= bounds.left && label.right <= bounds.right;
      })).toBe(true);
      await assertFooter(page, '.sl-plan-foot');
    } finally { await cleanupBoard(request, board); }
  });

  test('Assistant edit keeps a full-width footer and a legible label', async ({ page }) => {
    const root = guardedLeadsRoot();
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, LEADWRIGHT_STATE_FILE), leadwrightStateJson({ planner: { name: 'Fixture planner', stage: 'proposes', schedule: '0 8 * * 1-5' } }));
    try {
      await page.goto('/org/assistants/planner');
      await page.getByRole('radio', {name:'Settings',exact:true}).click();
      await page.getByTestId('assistant-edit-budget').click();
      await assertLabels(page, 'label:not(.sw-switch-row)');
      await assertFooter(page, 'form > :last-child');
    } finally { removeLeadsPath(root); }
  });
});
