import { expect, type Locator } from '@playwright/test';

export const TOP_INSET = 36;
export const BOTTOM_INSET = 28;
export const SIDE_INSET = 33;

export async function clearOfEdges(control: Locator, width: number, height: number, side: number) {
  await expect.poll(async () => {
    const box = await control.boundingBox();
    if (!box) return ['control not laid out'];
    return [
      box.y < TOP_INSET && 'top',
      box.y + box.height > height - BOTTOM_INSET + 1 && 'bottom',
      box.x < side && 'left',
      box.x + box.width > width - side + 1 && 'right',
    ].filter(Boolean);
  }, { message: `all sides clear at ${width}×${height}` }).toEqual([]);
  await expect(control).toBeInViewport({ ratio: 0.98 });
}

export async function revealByScrolling(control: Locator) {
  const position = (el: Element, action: 'reset' | 'reveal' | 'read') => {
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(parent).overflowY) || parent.scrollHeight <= parent.clientHeight) continue;
      if (action === 'reset') parent.scrollTop = 0;
      else if (action === 'reveal') {
        const target = el.getBoundingClientRect();
        const scroller = parent.getBoundingClientRect();
        // Scroll the route like the user does. scrollIntoView can also scroll
        // overflow:hidden ancestors and move the title bar out of the shell.
        parent.scrollTop += target.top - scroller.top + (target.height - parent.clientHeight) / 2;
      }
      return parent.scrollTop;
    }
    throw new Error('Content has no overflowing route scroller');
  };
  expect(await control.evaluate(position, 'reset' as const)).toBe(0);
  await control.evaluate(position, 'reveal' as const);
  await expect.poll(() => control.evaluate(position, 'read' as const)).toBeGreaterThan(0);
}
