/*
 * Keyboard walk (FR-01.38): Tab through a page forward, then backward from its end, and check every stop for a
 * visible focus ring inside the viewport. Split from a11y-audit.ts (300-line limit, one responsibility per file).
 */
import type { Page } from "@playwright/test";

const IN_PAGE = `
  window.__kb = (() => {
    const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option], [role=link], [tabindex]';
    const label = (el) => {
      const id = el.getAttribute('data-testid');
      const txt = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
      return el.tagName.toLowerCase() + (id ? '[' + id + ']' : '') + ' "' + txt + '"';
    };
    const ids = new WeakMap(); let next = 0;
    const idOf = (el) => { if (!ids.has(el)) ids.set(el, ++next); return ids.get(el); };
    const hasAlpha = (c) => { const m = c.match(/rgba?\\(([^)]*)\\)/); if (!m) return c !== 'transparent'; const p = m[1].split(/[ ,\\/]+/); return p.length < 4 || parseFloat(p[3]) > 0; };
    /* a ring counts only when focusing CHANGES the outline or shadow against the resting look taken before the walk
       (a resting card shadow is not a focus mark); no blur, so hover-revealed controls are not disturbed.
       A control with no resting entry (it appeared after the snapshot) is UNMARKED, never auto-marked. */
    const os = (e) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow].join('|'); };
    const full = (e) => { const c = getComputedStyle(e); return os(e) + '|' + c.borderColor + '|' + c.backgroundColor; };
    const restOs = new WeakMap(); const restFull = new WeakMap();
    // Transitions off, so a focus mark is read in the frame it appears (no waiting for a frame, which would also let a
    // dialog's focus scope pull focus back before the resting look is taken).
    const off = document.createElement('style');
    off.textContent = '*, *::before, *::after { transition: none !important; }';
    document.head.append(off);
    // an autofocused field must be measured without its focus
    const held = document.activeElement;
    if (held && held !== document.body) held.blur();
    document.querySelectorAll('*').forEach((e) => { restOs.set(e, os(e)); restFull.set(e, full(e)); });
    if (held && held !== document.body) held.focus();
    const ring = (el) => {
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && hasAlpha(s.outlineColor);
      const shadow = s.boxShadow !== 'none' && /\\d/.test(s.boxShadow);
      return (outline || shadow) && restOs.has(el) && restOs.get(el) !== os(el);
    };
    const fieldMark = (el) => restFull.has(el) && restFull.get(el) !== full(el);
    const GROUP = '[role=tablist], [role=radiogroup], [role=listbox], [role=menu]';
    const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
    return {
      /** the element that holds focus right now, and whether a ring is drawn on it or on a wrapper */
      stop: () => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        if (el.hasAttribute('data-radix-focus-guard')) return { skip: true };
        const wrapper = el.closest('[class*="focus"], label, [role=group], [role=tablist]');
        const r = el.getBoundingClientRect();
        const inView = r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
        return { label: label(el), ring: ring(el) || (el.getAttribute('role') === 'separator' && [...el.children].some(ring)) || (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && fieldMark(el)) || (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !!el.closest(':focus-within') && [el.parentElement, el.parentElement && el.parentElement.parentElement].some((w) => w && w.matches(':focus-within') && ring(w))) || (!!wrapper && wrapper !== el && wrapper.matches(':focus-within') && /^(LABEL)$/.test(wrapper.tagName) && ring(wrapper)), inView, xterm: !!el.closest('.xterm'), key: idOf(el), group: el.closest(GROUP) ? idOf(el.closest(GROUP)) : null };
      },
      /** every visible control that Tab should be able to reach */
      actions: () => [...document.querySelectorAll(INTERACTIVE)]
        .filter((el) => !el.closest('.xterm, [aria-hidden="true"], [inert]') && !el.disabled && shown(el) && getComputedStyle(el).pointerEvents !== 'none')
        .filter((el) => !(el.tabIndex < 0 && !/^(tab|radio|option|menuitem)$/.test(el.getAttribute('role') || '')))
        .map((el) => ({ label: label(el), tabIndex: el.tabIndex, role: el.getAttribute('role'), key: idOf(el), group: el.closest(GROUP) ? idOf(el.closest(GROUP)) : null })),
    };
  })();
`;

export interface KeyboardWalk {
  stops: string[];
  noRing: string[];
  offscreen: string[];
  unreachable: string[];
  /**
   * True when Tab ran into the terminal and the exit chord did not lead out of it (WCAG 2.1.2): xterm sends Tab
   * and Shift+Tab to the shell, so the app's own chord (TERMINAL_EXIT_CHORD) is the way out. Always false when it works.
   */
  terminalTrap: boolean;
}

/** The chord that leaves the embedded terminal (components/terminal/terminal-exit-key.ts). */
export const TERMINAL_EXIT_CHORD = "Control+Shift+Period";

type Stop = { label: string; ring: boolean; inView: boolean; xterm: boolean; key: number; group: number | null; skip?: boolean } | null;
type KbWindow = {
  __kb: { stop(): Stop; actions(): Array<{ label: string; role: string | null; key: number; group: number | null; tabIndex: number }> };
};

/**
 * Tab through the page forward, then backward from its end (Shift+Tab). Every stop must show a focus
 * ring and be inside the viewport; every visible control must be a stop of one of the two walks (or a
 * member of a roving group, where one stop stands for its siblings: tabs, radios, options, menu items).
 */
export async function walkKeyboard(page: Page, maxStops = 150): Promise<KeyboardWalk> {
  await page.evaluate(IN_PAGE);
  const seen = new Set<number>();
  const seenGroups = new Set<number>();
  const out: KeyboardWalk = { stops: [], noRing: [], offscreen: [], unreachable: [], terminalTrap: false };

  for (const direction of ["Tab", "Shift+Tab"] as const) {
    const thisWalk = new Set<number>();
    await page.evaluate((fromEnd) => {
      // Start the sequential order at the very top (or end) of the document, whatever held focus before.
      const start = document.createElement("span");
      start.tabIndex = -1;
      if (fromEnd) document.body.append(start);
      else document.body.prepend(start);
      start.focus();
      start.remove();
    }, direction === "Shift+Tab");
    for (let i = 0; i < maxStops; i++) {
      await page.keyboard.press(direction);
      let stop = await page.evaluate(() => (window as unknown as KbWindow).__kb.stop());
      if (stop?.xterm && direction === "Tab") {
        // The terminal keeps Tab for the shell: leave it with the app's own chord, then carry on after it.
        await page.keyboard.press(TERMINAL_EXIT_CHORD);
        stop = await page.evaluate(() => (window as unknown as KbWindow).__kb.stop());
      }
      if (!stop) break;
      if (stop.skip) continue;
      if (stop.xterm) {
        // Forward: the chord did not leave. Backward: Shift+Tab belongs to the shell, the controls before the terminal
        // were reached by the forward walk (through the skip link).
        if (direction === "Tab") out.terminalTrap = true;
        break;
      }
      // Stop on a cycle within THIS direction only: a control the forward walk saw does not end the backward walk
      // (a hover/focus-revealed button zone is reached from one side only).
      if (thisWalk.has(stop.key)) break;
      thisWalk.add(stop.key);
      if (seen.has(stop.key)) continue;
      seen.add(stop.key);
      if (stop.group !== null) seenGroups.add(stop.group);
      out.stops.push(stop.label);
      if (!stop.ring) out.noRing.push(stop.label);
      if (!stop.inView) out.offscreen.push(stop.label);
    }
  }
  const actions = await page.evaluate(() => (window as unknown as KbWindow).__kb.actions());
  const roving = new Set(["tab", "radio", "option", "menuitem"]);
  for (const a of actions) {
    if (seen.has(a.key)) continue;
    // reached by arrow keys inside its group, but only when a sibling of the same group was a Tab stop
    if (a.role && roving.has(a.role) && a.group !== null && seenGroups.has(a.group)) continue;
    out.unreachable.push(a.label);
  }
  return out;
}
