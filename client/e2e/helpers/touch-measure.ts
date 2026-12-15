/*
 * In-page measurements for the touch foundations (FR-01.38): text size, field
 * size, hit area, safe-area overlap and scrollbar colour. Each returns a list of
 * human-readable offenders, so a failing assertion names what to fix.
 *
 * The xterm tree is excluded everywhere: its metrics are pinned (ADR-097).
 */
import type { Page } from "@playwright/test";

const IN_PAGE = `
  window.__tm = (() => {
    const label = (el) => {
      const id = el.getAttribute('data-testid');
      const cls = (typeof el.className === 'string' ? el.className : '').split(' ').slice(0, 3).join('.');
      const txt = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30);
      return el.tagName.toLowerCase() + (id ? '[' + id + ']' : cls ? '.' + cls : '') + ' "' + txt + '"';
    };
    const skip = (el) => !!el.closest('.xterm, [aria-hidden="true"], .sr-only');
    const visible = (el) => {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    /* the part of el's box that its clipping ancestors let through */
    const clipped = (el, rect) => {
      let { left, right, top, bottom } = rect;
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const r = p.getBoundingClientRect();
        left = Math.max(left, r.left); right = Math.min(right, r.right);
        top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
      }
      left = Math.max(left, 0); right = Math.min(right, innerWidth);
      top = Math.max(top, 0); bottom = Math.min(bottom, innerHeight);
      return right - left > 1 && bottom - top > 1 ? { left, right, top, bottom } : null;
    };
    const textNodes = () => {
      const out = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!n.textContent.trim() || !el || skip(el) || !visible(el)) continue;
        if (el.closest('option, script, style')) continue;
        out.push([n, el]);
      }
      return out;
    };
    const FIELDS = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=file]), select, textarea, [contenteditable]:not([contenteditable="false"])';
    const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio]';
    const interactive = () => [...document.querySelectorAll(INTERACTIVE)].filter(
      (el) => !skip(el) && visible(el) && getComputedStyle(el).pointerEvents !== 'none');
    /* a link or file chip inside a running sentence is exempt (WCAG 2.5.8 "inline") */
    /* a card's title link is stretched over the whole card (::after): its tap target is the card, cut into pieces by the
       raised controls, so the box of the title text is not what a finger meets */
    const stretchedLink = (el) => el.matches('.task-card-link, .lc-name-link');
    const inlineLink = (el) => stretchedLink(el) || el.classList.contains('mc-file') || el.tagName === 'A' && getComputedStyle(el).display === 'inline' &&
      [...el.parentElement.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim().length > 1);

    return {
      smallText: (min) => textNodes()
        .filter(([, el]) => parseFloat(getComputedStyle(el).fontSize) < min - 0.01)
        .map(([, el]) => getComputedStyle(el).fontSize + ' ' + label(el)),
      smallFields: (min) => [...document.querySelectorAll(FIELDS)]
        .filter((el) => !skip(el) && visible(el) && parseFloat(getComputedStyle(el).fontSize) < min - 0.01)
        .map((el) => getComputedStyle(el).fontSize + ' ' + label(el)),
      fieldSizes: () => [...document.querySelectorAll(FIELDS)]
        .filter((el) => !skip(el) && visible(el))
        .map((el) => parseFloat(getComputedStyle(el).fontSize)),
      smallTargets: (min) => {
        const out = [];
        for (const el of interactive()) {
          if (inlineLink(el)) continue;
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const r = el.getBoundingClientRect();
          const box = clipped(el, r);
          if (!box) continue;
          const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
          const mine = (x, y) => {
            const hit = document.elementFromPoint(x, y);
            if (!hit) return false;
            return el === hit || el.contains(hit) || (hit.closest('label') && hit.closest('label').control === el);
          };
          if (!mine(cx, cy)) {
            /* another control on top is a defect; a plain overlay is not */
            const hit = document.elementFromPoint(cx, cy);
            const other = hit && hit.closest(INTERACTIVE);
            if (other && !other.contains(el)) out.push('covered ' + label(el) + ' by ' + label(other));
            continue;
          }
          const reach = (dx, dy) => { let d = 0; while (d < min && mine(cx + dx * (d + 1), cy + dy * (d + 1))) d++; return d; };
          const w = reach(-1, 0) + reach(1, 0) + 1;
          const h = reach(0, -1) + reach(0, 1) + 1;
          if (w < min || h < min) out.push(w + 'x' + h + ' ' + label(el));
        }
        return out;
      },
      insideInsets: (inset) => {
        const out = [];
        const check = (el, rect, what) => {
          const b = clipped(el, rect);
          if (b && (b.left < inset - 0.5 || b.right > innerWidth - inset + 0.5))
            out.push(what + ' ' + Math.round(b.left) + '..' + Math.round(b.right) + ' ' + label(el));
        };
        for (const el of interactive()) check(el, el.getBoundingClientRect(), 'control');
        for (const [n, el] of textNodes()) {
          const range = document.createRange(); range.selectNodeContents(n);
          for (const rect of range.getClientRects()) check(el, rect, 'text');
        }
        return out;
      },
      /* two title-bar controls drawn on top of each other */
      overlappingControls: () => {
        const els = interactive().filter((el) => el.closest('.page-head'));
        const out = [];
        for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
          const a = els[i], b = els[j];
          if (a.contains(b) || b.contains(a)) continue;
          const p = clipped(a, a.getBoundingClientRect()), q = clipped(b, b.getBoundingClientRect());
          if (p && q && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 &&
              Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(label(a) + ' over ' + label(b));
        }
        return out;
      },
      /* every vertical scroller: transparent track, thin, translucent thumb */
      opaqueScrollbars: () => {
        const scrollers = [...document.querySelectorAll('main *')].filter(
          (el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && visible(el) && !skip(el));
        return {
          count: scrollers.length,
          bad: scrollers.filter((el) => {
            const s = getComputedStyle(el);
            if (s.scrollbarWidth === 'none') return false;
            const m = s.scrollbarColor.match(/^rgba\\(([^)]*)\\) rgba\\(0, 0, 0, 0\\)$/);
            return !(s.scrollbarWidth === 'thin' && m && parseFloat(m[1].split(',')[3]) < 1);
          }).map((el) => getComputedStyle(el).scrollbarColor + ' ' + getComputedStyle(el).scrollbarWidth + ' ' + label(el)),
        };
      },
    };
  })();
`;

export async function measure<T = string[]>(page: Page, call: string): Promise<T> {
  await page.evaluate(IN_PAGE);
  return page.evaluate(`window.__tm.${call}`) as Promise<T>;
}
