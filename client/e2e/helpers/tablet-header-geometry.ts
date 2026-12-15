import { expect, type Locator } from '@playwright/test';

/** Arm before a search tap so even the first rendered open frame is measured. */
export async function sampleTabletHeader(head: Locator, openSearch?: () => Promise<void>) {
  const sampled = head.evaluate((header, waitForOpen) => new Promise<{ heights: number[]; issues: string[]; layouts: object[] }>((resolve, reject) => {
    const heights = new Set<number>();
    const issues = new Set<string>();
    const layouts: object[] = [];
    const armedAt = performance.now();
    let start = waitForOpen ? undefined : armedAt;
    if (waitForOpen) header.setAttribute('data-e2e-sampling', 'true');
    const clips = (overflow: string) => overflow !== 'visible';
    function frame(now: number) {
      if (start === undefined) {
        if (header.getAttribute('data-search') === 'open') start = now;
        else {
          if (now - armedAt < 10_000) requestAnimationFrame(frame);
          else {
            header.removeAttribute('data-e2e-sampling');
            reject(new Error('Search did not open while sampling the header'));
          }
          return;
        }
      }
      const box = header.getBoundingClientRect();
      const height = Math.round(box.height);
      if (!heights.has(height)) {
        const inner = header.querySelector('.inner')!;
        const { paddingBlockStart, paddingBlockEnd, flexWrap } = getComputedStyle(inner);
        const children = [...header.querySelectorAll('.page-head-lead, .sl-title, .sl-title-name, .sl-title-pill, .page-sub, .page-head-search, .page-head-end')].map(el => {
          const rect = el.getBoundingClientRect();
          const { display, webkitLineClamp, lineHeight, whiteSpace, fontSize } = getComputedStyle(el);
          return { className: el.className, width: rect.width, height: rect.height, display, webkitLineClamp, lineHeight, whiteSpace, fontSize };
        });
        layouts.push({ height, width: box.width, frameMs: now - start, fit: header.getAttribute('data-fit'),
          singleRow: header.hasAttribute('data-single-row'), search: header.getAttribute('data-search'),
          paddingBlockStart, paddingBlockEnd, flexWrap, children });
        heights.add(height);
      }
      const elements = Array.from(header.querySelectorAll('button, a[href], input, h1:not(.sr-only), .page-sub')).flatMap((element) => {
        if (!element.checkVisibility()) return [];
        const rect = element.getBoundingClientRect();
        const label = element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName;
        return rect.width && rect.height ? [{ element, rect, label }] : [];
      });
      for (const [index, { element, rect, label }] of elements.entries()) {
        if (rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1) {
          issues.add(`Outside header: ${label}`);
        }
        // Ship's Log has a title and subtitle sharing one lead cluster. It is
        // the cluster that aligns with the controls, not each line by itself.
        const row = element.matches('h1, .page-sub') ? element.closest('.page-head-lead')!.getBoundingClientRect() : rect;
        if (Math.abs((row.top + row.bottom - box.top - box.bottom) / 2) > 8) issues.add(`Off row: ${label}`);
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (!clips(style.overflowX) && !clips(style.overflowY)) continue;
          const bounds = parent.getBoundingClientRect();
          const left = bounds.left + parent.clientLeft;
          const top = bounds.top + parent.clientTop;
          if ((clips(style.overflowX) && (rect.left < left - 1 || rect.right > left + parent.clientWidth + 1)) ||
              (clips(style.overflowY) && (rect.top < top - 1 || rect.bottom > top + parent.clientHeight + 1))) {
            issues.add(`Clipped: ${label} by ${parent.className || parent.tagName}`);
          }
        }
        for (const other of elements.slice(index + 1)) {
          if (Math.min(rect.right, other.rect.right) - Math.max(rect.left, other.rect.left) > 1 &&
              Math.min(rect.bottom, other.rect.bottom) - Math.max(rect.top, other.rect.top) > 1) {
            issues.add(`Overlap: ${label} / ${other.label}`);
          }
        }
      }
      if (now - start < 5000) requestAnimationFrame(frame);
      else {
        if (waitForOpen) header.removeAttribute('data-e2e-sampling');
        resolve({ heights: [...heights], issues: [...issues], layouts });
      }
    }
    requestAnimationFrame(frame);
  }), Boolean(openSearch));
  if (!openSearch) return sampled;
  const trigger = (async () => {
    await expect(head).toHaveAttribute('data-e2e-sampling', 'true');
    await openSearch();
  })();
  const [result] = await Promise.all([sampled, trigger]);
  return result;
}
