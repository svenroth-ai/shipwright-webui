/*
 * Accessibility audit helpers (FR-01.38, mobile-app unit 13): the axe run and the
 * keyboard walk that spec 123 applies to every screen.
 *
 * axe rules are NEVER disabled. The only exclusion is the xterm DOM (its metrics
 * and colours belong to the terminal library and the user's terminal theme, ADR-097);
 * the reason is the constant below, which the spec echoes into its report.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

/** Why `.xterm` is excluded from the scan (written into the audit report too). */
export const XTERM_EXCLUSION_REASON =
  "xterm.js renders the terminal: its cell colours come from the user's terminal theme, its helper textarea is 0x0 on purpose " +
  "(ADR-097), and its accessibility tree is a library concern, not this app's markup.";
export const XTERM_SELECTOR = ".xterm";

export interface AxeSummary {
  screen: string;
  size: string;
  serious: string[];
  lesser: string[];
  incomplete: string[];
}

/** One axe run: every rule on, only `.xterm` excluded. Serious and critical findings are returned as lines. */
export async function runAxe(page: Page, screen: string, size: string): Promise<AxeSummary> {
  const result = await new AxeBuilder({ page }).exclude(XTERM_SELECTOR).analyze();
  const line = (v: (typeof result.violations)[number], n: (typeof v.nodes)[number]) =>
    `${v.id} [${v.impact}] ${n.target.join(" ")} :: ${(n.failureSummary ?? "").split("\n").slice(1, 2).join("").trim()} :: ${n.html.replace(/\s+/g, " ").slice(0, 220)}`;
  const serious: string[] = [];
  const lesser: string[] = [];
  for (const v of result.violations) {
    for (const n of v.nodes) (v.impact === "serious" || v.impact === "critical" ? serious : lesser).push(line(v, n));
  }
  const incomplete = result.incomplete.map((i) => `${i.id} x${i.nodes.length}`);
  return { screen, size, serious, lesser, incomplete };
}

/** Append one JSON line per run to $A11Y_REPORT (a file outside the repository) for the audit report. */
export function recordAxe(summary: AxeSummary): void {
  const file = process.env.A11Y_REPORT;
  if (!file) return;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(summary) + "\n", "utf8");
}

export async function auditScreen(page: Page, screen: string, size: string): Promise<void> {
  const summary = await runAxe(page, screen, size);
  recordAxe(summary);
  expect(summary.serious, `axe serious/critical on ${screen} @${size}`).toEqual([]);
}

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
    const sig = (el) => { const s = getComputedStyle(el); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor].join('|'); };
    /* a ring counts only when focusing CHANGES the outline or shadow against the resting look taken before the walk
       (a resting card shadow is not a focus mark); no blur, so hover-revealed controls are not disturbed */
    const sg = (e) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join('|'); };
    const rest = new WeakMap();
    const held = document.activeElement; // an autofocused field must be measured without its focus
    if (held && held !== document.body) held.blur();
    document.querySelectorAll(INTERACTIVE).forEach((e) => rest.set(e, sg(e)));
    if (held && held !== document.body) held.focus();
    const focusMark = (el) => !rest.has(el) || rest.get(el) !== sg(el);
    const ring = (el) => {
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && hasAlpha(s.outlineColor);
      const shadow = s.boxShadow !== 'none' && /\\d/.test(s.boxShadow);
      return outline || shadow;
    };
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
        return { label: label(el), ring: (ring(el) && focusMark(el)) || (el.getAttribute('role') === 'separator' && [...el.children].some(ring)) || (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && focusMark(el)) || (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !!el.closest(':focus-within') && [el.parentElement, el.parentElement && el.parentElement.parentElement].some((w) => w && w.matches(':focus-within') && ring(w))) || (!!wrapper && wrapper !== el && wrapper.matches(':focus-within') && /^(LABEL)$/.test(wrapper.tagName) && ring(wrapper)), inView, xterm: !!el.closest('.xterm'), key: idOf(el) };
      },
      /** every visible control that Tab should be able to reach */
      actions: () => [...document.querySelectorAll(INTERACTIVE)]
        .filter((el) => !el.closest('.xterm, [aria-hidden="true"], [inert]') && !el.disabled && shown(el) && getComputedStyle(el).pointerEvents !== 'none')
        .filter((el) => !(el.tabIndex < 0 && !/^(tab|radio|option|menuitem)$/.test(el.getAttribute('role') || '')))
        .map((el) => ({ label: label(el), tabIndex: el.tabIndex, role: el.getAttribute('role'), key: idOf(el) })),
    };
  })();
`;

export interface KeyboardWalk {
  stops: string[];
  noRing: string[];
  offscreen: string[];
  unreachable: string[];
  /**
   * True when Tab ran into the terminal and stayed there: xterm sends Tab and Shift+Tab to the shell,
   * so the terminal is a one-way door. Controls after it are reached from the other direction
   * (Shift+Tab from the end of the page); the trap itself is a recorded finding, not hidden.
   */
  terminalTrap: boolean;
}

type Stop = { label: string; ring: boolean; inView: boolean; xterm: boolean; key: number; skip?: boolean } | null;
type KbWindow = {
  __kb: { stop(): Stop; actions(): Array<{ label: string; role: string | null; key: number; tabIndex: number }> };
};

/**
 * Tab through the page forward, then backward from its end (Shift+Tab). Every stop must show a focus
 * ring and be inside the viewport; every visible control must be a stop of one of the two walks (or a
 * member of a roving group, where one stop stands for its siblings: tabs, radios, options, menu items).
 */
export async function walkKeyboard(page: Page, maxStops = 150): Promise<KeyboardWalk> {
  await page.evaluate(IN_PAGE);
  const seen = new Set<number>();
  const out: KeyboardWalk = { stops: [], noRing: [], offscreen: [], unreachable: [], terminalTrap: false };

  for (const direction of ["Tab", "Shift+Tab"] as const) {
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
      const stop = await page.evaluate(() => (window as unknown as KbWindow).__kb.stop());
      if (!stop) break;
      if (stop.skip) continue;
      if (stop.xterm) {
        out.terminalTrap = true;
        break;
      }
      if (seen.has(stop.key)) break;
      seen.add(stop.key);
      out.stops.push(stop.label);
      if (!stop.ring) out.noRing.push(stop.label);
      if (!stop.inView) out.offscreen.push(stop.label);
    }
  }
  const actions = await page.evaluate(() => (window as unknown as KbWindow).__kb.actions());
  const roving = new Set(["tab", "radio", "option", "menuitem"]);
  for (const a of actions) {
    if (seen.has(a.key)) continue;
    if (a.role && roving.has(a.role) && out.stops.length > 0) continue; // reached by arrow keys inside its group
    out.unreachable.push(a.label);
  }
  return out;
}
