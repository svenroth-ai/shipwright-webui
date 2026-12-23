import { expect, test } from '@playwright/test';
import { cleanupBoard, seedBoard } from '../helpers/board-fixture';
import { captureUnit3 } from '../helpers/unit3-capture';
import { touchOf } from "../helpers/touch-area";

const profiles = [[390, 844, true], [820, 1180, true], [1180, 820, true], [1180, 820, false], [1440, 900, false]] as const;
const dialogs = ['new-task', 'new-iterate', 'new-plain'];

function ratio(a: string, b: string) {
  function luminance(value: string) {
    const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
    if (!match) throw new Error(`Expected an opaque color, received ${value}`);
    return match.slice(1).map(Number).map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
      .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i]!, 0);
  }
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (hi + .05) / (lo + .05);
}

for (const [width, height, touch] of profiles) {
  test.describe(`${width}px ${touch ? 'touch' : 'mouse'}`, { tag: ['@FR-01.38'] }, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });
    if (width === 820) {
      test('the tablet header stays settled and fits again after resizing the same page', async ({ page, request }) => {
        const board = await seedBoard(page, request, 'Dialog fixture');
        try {
          await page.goto('/');
          await expect(page.getByTestId('plain-claude-button')).toBeEnabled();
          const header = page.locator('.page-head');
          await expect(header).toHaveAttribute('data-single-row', 'true');
          const frames = await header.evaluate(async node => {
            const sizes = [];
            for (let n = 0; n < 16; n++) {
              await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
              sizes.push(`${node.getAttribute('data-fit')}:${node.getBoundingClientRect().height}`);
            }
            return sizes;
          });
          expect(new Set(frames).size).toBe(1);
          await page.setViewportSize({ width: 1440, height: 900 });
          await expect(header).not.toHaveAttribute('data-single-row', 'true');
          await expect(header).toHaveAttribute('data-fit', /^[0-3]$/);
          const inner = header.locator('.inner');
          expect(await inner.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
          const plain = (await page.getByTestId('plain-claude-button').boundingBox())!;
          expect(plain.x + plain.width).toBeLessThanOrEqual(1440);
        } finally { await cleanupBoard(request, board); }
      });
    }
    for (const name of dialogs) {
      test(`${width}px ${touch ? 'touch' : 'mouse'}: ${name} distinguishes selection and focus in normal and forced colors`, async ({ page, request }) => {
        const board = await seedBoard(page, request, 'Dialog fixture');
        try {
          await page.route('**/api/settings', async route => {
            const response = await route.fetch();
            const body = await response.json();
            await route.fulfill({ response, json: { ...body, data: { ...body.data, codexAvailability: 'both' } } });
          });
          await page.goto('/');
          const activate = (control: ReturnType<typeof page.getByTestId>) => touch ? control.tap() : control.click();
          const ready = page.getByTestId(width === 390 ? 'create-menu-caret' : 'plain-claude-button');
          await expect(ready).toBeEnabled();
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          if (width === 390) {
            await activate(page.getByTestId('create-menu-caret'));
            await activate(page.getByTestId(name === 'new-plain' ? 'plain-claude-button' : `create-menu-item-${name}`));
          } else if (name === 'new-plain') await activate(page.getByTestId('plain-claude-button'));
          else if (name === 'new-task' && width !== 820) await activate(page.getByTestId('create-menu-primary'));
          else {
            await activate(page.getByTestId('create-menu-caret'));
            await activate(page.getByRole('menuitem', { name: name === 'new-task' ? /new task/i : /new iterate/i }));
          }
          const dialog = page.getByRole('dialog');
          const runtime = dialog.getByRole('radiogroup', { name: 'Runtime' });
          const groups = name === 'new-iterate' ? [runtime, dialog.getByRole('radiogroup', { name: 'Autonomy' })] : [runtime];
          if (name === 'new-iterate') {
            const choice = dialog.getByRole('radio', { name: 'Autonomous', exact: true });
            const glyph = choice.locator('svg');
            await expect(glyph).toBeVisible();
            expect((await glyph.boundingBox())?.width).toBeGreaterThanOrEqual(12);
            // switching the value does not move whatever sits below (design-check A2), and the label clears the segment edge
            const field = dialog.getByTestId('autonomy-toggle');
            const guidedChoice = dialog.getByRole('radio', { name: 'Guided', exact: true });
            await activate(guidedChoice);
            const heightGuided = (await field.boundingBox())!.height;
            await activate(choice);
            const heightAutonomous = (await field.boundingBox())!.height;
            expect(Math.abs(heightGuided - heightAutonomous), 'Autonomy field keeps its height when the value switches').toBeLessThanOrEqual(0.5);
            const segBox = (await choice.boundingBox())!;
            const labelBox = await choice.evaluate((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              const r = range.getBoundingClientRect();
              return { left: r.left, right: r.right };
            });
            expect(labelBox.left - segBox.x, 'label clears the left segment edge').toBeGreaterThanOrEqual(8);
            expect(segBox.x + segBox.width - labelBox.right, 'label clears the right segment edge').toBeGreaterThanOrEqual(8);
            await activate(guidedChoice);
          }
          const strip = dialog.getByTestId('project-context-strip');
          await expect(strip).toHaveCSS('background-color', 'rgb(214, 211, 209)');
          await expect(strip).toHaveCSS('color', 'rgb(68, 64, 60)');
          await captureUnit3(page, name);
          for (const group of groups) {
            await expect(group).toHaveCSS('background-color', 'rgb(214, 211, 209)');
            const selected = group.getByRole('radio', { checked: true });
            await expect(selected).toHaveCSS('background-color', 'rgb(255, 255, 255)');
            await expect(selected).toHaveCSS('color', 'rgb(28, 25, 23)');
            // no outline around the chosen segment: the normal soft shadow, white fill and bolder text carry it (design-check A1)
            await expect(selected).toHaveCSS('box-shadow', 'rgba(28, 25, 23, 0.1) 0px 1px 2px 0px, rgba(28, 25, 23, 0.18) 0px 1px 4px 0px');
            await expect(selected).toHaveCSS('font-weight', '600');
            const segs = await group.getByRole('radio').all();
            const gb = (await group.boundingBox())!;
            const first = (await segs[0]!.boundingBox())!;
            const second = (await segs[1]!.boundingBox())!;
            // two equal segments filling the whole field (Runtime and Autonomy alike), at every width
            expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
            expect(first.width + second.width + 12).toBeGreaterThanOrEqual(gb.width - 2);
            const track = await group.evaluate(el => getComputedStyle(el).backgroundColor);
            const fill = await selected.evaluate(el => getComputedStyle(el).backgroundColor);
            const text = await selected.evaluate(el => getComputedStyle(el).color);
            const quietText = await group.getByRole('radio', { checked: false }).first().evaluate(el => getComputedStyle(el).color);
            const stripPaint = await strip.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor] as const);
            expect(ratio(text, fill)).toBeGreaterThanOrEqual(4.5);
            expect(ratio(quietText, track)).toBeGreaterThanOrEqual(4.5);
            expect(ratio(...stripPaint)).toBeGreaterThanOrEqual(4.5);
            for (const segment of await group.getByRole('radio').all()) {
              const box = (await segment.boundingBox())!;
              expect(touch ? (await touchOf(segment)).areaH : box.height).toBeGreaterThanOrEqual(touch ? 44 : 32);
              if (touch) expect(box.width).toBeGreaterThanOrEqual(44);
            }
            await selected.press('ArrowRight');
            await expect(selected).toBeFocused();
            const focus = await selected.evaluate(el => getComputedStyle(el).outlineColor);
            for (const adjacent of [fill, track]) expect(ratio(focus, adjacent)).toBeGreaterThanOrEqual(3);
            await page.emulateMedia({ forcedColors: 'active' });
            await expect(selected).toHaveCSS('outline-style', 'solid');
            await expect(selected).toHaveCSS('outline-width', '2px');
            const other = group.getByRole('radio', { checked: false }).first();
            await other.focus();
            await expect(other).toHaveCSS('outline-style', 'solid');
            await expect(selected).toHaveCSS('outline-style', 'none');
            const chosenFill = await selected.evaluate(el => getComputedStyle(el).backgroundColor);
            const otherFill = await other.evaluate(el => getComputedStyle(el).backgroundColor);
            expect(chosenFill).not.toBe(otherFill);
            await page.emulateMedia({ forcedColors: 'none' });
          }
          await page.keyboard.press('Escape');
        } finally { await cleanupBoard(request, board); }
      });
    }
  });
}
