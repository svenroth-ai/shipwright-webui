/*
 * Accessibility audit helpers (FR-01.38, mobile-app unit 13): the axe run and the per-screen check
 * that spec 123 applies to every screen. The keyboard walk is a11y-keyboard-walk.ts, the menu walk a11y-menu-walk.ts.
 *
 * axe rules are NEVER disabled. The only exclusion is the xterm DOM (its metrics
 * and colours belong to the terminal library and the user's terminal theme, ADR-097);
 * the reason is the constant below, which the spec echoes into its report.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { measure } from "./touch-measure";
import { walkKeyboard, type KeyboardWalk } from "./a11y-keyboard-walk";
import { smallMenuItems, walkOpenMenu } from "./a11y-menu-walk";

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
      const small = await smallMenuItems(page);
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

