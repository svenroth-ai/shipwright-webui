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
import { writeFileSync } from "node:fs";
import path from "node:path";
import { measure } from "./touch-measure";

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
   * True when Tab ran into the terminal and stayed there: xterm sends Tab and Shift+Tab to the shell,
   * so the terminal is a one-way door. Controls after it are reached from the other direction
   * (Shift+Tab from the end of the page); the trap itself is a recorded finding, not hidden.
   */
  terminalTrap: boolean;
}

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
      const stop = await page.evaluate(() => (window as unknown as KbWindow).__kb.stop());
      if (!stop) break;
      if (stop.skip) continue;
      if (stop.xterm) {
        out.terminalTrap = true;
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

const MENU_ITEM = '[role=menu] [role=menuitem], [role=menu] [role=menuitemradio], [role=menu] [role=menuitemcheckbox]';

/**
 * Walk INSIDE an open menu with ArrowDown (the menu is the thing under test, not the page behind it): every item
 * must take focus, show a mark (a changed outline, shadow, border or background against its resting look, since a
 * menu item is marked by its highlight), and the menu must still be open afterwards.
 */
export async function walkOpenMenu(page: Page): Promise<{ items: string[]; unmarked: string[]; leftMenu: string[]; stillOpen: boolean }> {
  await page.waitForTimeout(300); // Radix finishes moving focus into the menu a moment after it opens
  const count = await page.locator(MENU_ITEM).count();
  expect(count, "an open menu has items").toBeGreaterThan(1);
  // One in-page reader: the look of every item, and which one holds focus.
  const look = () =>
    page.evaluate((sel) => {
      const all = [...document.querySelectorAll(sel)];
      const sig = (e: Element) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.outlineColor, c.boxShadow, c.borderColor, c.backgroundColor].join("|"); };
      const el = document.activeElement;
      return { sigs: all.map(sig), idx: el ? all.indexOf(el) : -1, inMenu: !!el?.closest("[role=menu]"), label: (el?.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40) };
    }, MENU_ITEM);
  const out = { items: [] as string[], unmarked: [] as string[], leftMenu: [] as string[], stillOpen: false };
  const focused: Array<{ label: string; sig: string } | undefined> = [];
  let prev = -1;
  const first = await look(); // opened by keyboard: Radix has already focused one item
  for (let i = 0; i < count; i++) {
    const r = i === 0 ? first : await (async () => { await page.keyboard.press("ArrowDown"); await page.waitForTimeout(150); return look(); })();
    if (!r.inMenu) { out.leftMenu.push(`step ${i + 1}: focus left the menu (${r.label || "page"})`); break; }
    if (i > 0 && r.idx === prev) { out.leftMenu.push(`ArrowDown did not move past "${r.label}" (seen: ${out.items.join(" > ")})`); break; }
    prev = r.idx;
    out.items.push(r.label);
    focused[r.idx] = { label: r.label, sig: r.sigs[r.idx] };
  }
  // The resting look: items that no longer hold focus, and (for the last one) the look from before it was reached.
  const end = await look();
  focused.forEach((f, idx) => {
    if (!f) return;
    const rest = idx === end.idx ? first.sigs[idx] : end.sigs[idx];
    if (idx === end.idx && idx === first.idx) return; // single focused item: no resting look to compare with
    if (rest === f.sig) out.unmarked.push(f.label);
  });
  out.stillOpen = await page.locator("[role=menu]").first().isVisible();
  return out;
}

function writeWalk(screen: string, size: string, body: unknown): void {
  const dir = process.env.A11Y_REPORT ? path.dirname(process.env.A11Y_REPORT) : "";
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `keyboard-${screen}-${size}.json`), JSON.stringify(body, null, 2));
}

/**
 * The whole check one screen gets: axe, the touch measures on touch widths, the keyboard walk (written to
 * keyboard-<screen>-<size>.json beside $A11Y_REPORT), and every walk expectation except the terminal trap,
 * which the caller states because only the terminal screen has it.
 */
export async function checkScreen(page: Page, screen: string, size: string, touch: boolean, popup = false): Promise<KeyboardWalk> {
  await auditScreen(page, screen, size);
  if (touch) {
    expect(await measure(page, "smallText(12)"), "text below 12px").toEqual([]);
    expect(await measure(page, "smallFields(16)"), "fields below 16px").toEqual([]);
    if (popup) {
      // An open (non-modal) menu overlaps the page behind it on purpose; what must reach 44px are the menu's own items.
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('[role=menu] [role=menuitem], [role=menu] [role=menuitemradio], [role=menu] [role=menuitemcheckbox]')]
          .map((e) => ({ r: e.getBoundingClientRect(), t: (e.textContent ?? "").trim().slice(0, 30) }))
          .filter((x) => x.r.width > 0 && x.r.height < 44)
          .map((x) => `${Math.round(x.r.width)}x${Math.round(x.r.height)} menuitem "${x.t}"`),
      );
      expect(small, "menu items below 44px").toEqual([]);
    } else expect(await measure(page, "smallTargets(44)"), "targets below 44px").toEqual([]);
  }
  if (popup && (await page.locator('[role=menu]').count()) > 0) {
    // The page behind an open menu is not walked (the closed board has its own screen): the menu is.
    const m = await walkOpenMenu(page);
    writeWalk(screen, size, { menu: m });
    expect(m.leftMenu, "ArrowDown stays inside the open menu").toEqual([]);
    expect(m.unmarked, "menu items without a mark when focused").toEqual([]);
    expect(m.stillOpen, "the menu is still open after the walk").toBe(true);
    return { stops: m.items, noRing: m.unmarked, offscreen: [], unreachable: [], terminalTrap: false };
  }
  const walk = await walkKeyboard(page);
  writeWalk(screen, size, walk);
  expect(walk.stops.length, "Tab reaches at least one control").toBeGreaterThan(0);
  expect(walk.noRing, "stops without a visible focus ring").toEqual([]);
  expect(walk.offscreen, "stops outside the viewport").toEqual([]);
  expect(walk.unreachable, "controls Tab does not reach").toEqual([]);
  return walk;
}

/** Open the menu behind `triggerId` with Enter, press ArrowDown once: the menu stays open and focus moves to the next item. */
export async function expectArrowKeysStayInMenu(page: Page, triggerId: string): Promise<void> {
  const trigger = page.getByTestId(triggerId).first();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const items = page.locator("[role=menu] [role=menuitem], [role=menu] [role=menuitemradio]");
  await expect(items.first()).toBeVisible();
  await page.waitForTimeout(300); // Radix finishes moving focus into the menu a moment after it opens
  const at = () => items.evaluateAll((els) => (els as Element[]).indexOf(document.activeElement as Element));
  await expect.poll(at, { message: `${triggerId}: Enter puts focus on a menu item` }).toBeGreaterThanOrEqual(0);
  const before = await at();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[role=menu]").first(), `${triggerId}: the menu is still open after ArrowDown`).toBeVisible();
  expect(await at(), `${triggerId}: ArrowDown moves to the next item`).toBe((before + 1) % (await items.count()));
  await page.keyboard.press("Escape");
  await expect(page.locator("[role=menu]")).toHaveCount(0);
}
