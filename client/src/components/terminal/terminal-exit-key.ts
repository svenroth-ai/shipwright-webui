/*
 * Keyboard exit from the embedded terminal (WCAG 2.1.2 No Keyboard Trap, FR-01.38).
 *
 * xterm sends Tab and Shift+Tab to the shell, so they cannot leave the terminal. The exit
 * chord is Ctrl+Shift+Period (Control, not Command, on a Mac). It is matched on `code`, so it
 * is the same physical key on a Swiss, German or US layout.
 *
 * Chosen (iterate-2026-12-15-5-keyboard) after checking what else binds it:
 *  - Claude Code (interactive-mode + keybindings docs): binds Ctrl+Enter, Ctrl+Shift+C and the usual
 *    Ctrl letters, no Ctrl+Shift+Period. Codex CLI TUI: Ctrl+Shift+P is its only Ctrl+Shift chord.
 *  - Chrome (shortcut table, support.google.com/chrome/answer/157179): no Ctrl+Shift+Period.
 *  - Firefox (support.mozilla.org) and Safari (support.apple.com) shortcut pages are script-rendered and could not be
 *    read by the checker: Ctrl+Shift+Period is UNVERIFIED there and recorded as such in the unit result.
 *  - Rejected: Ctrl+Shift+M (Firefox responsive design mode), Ctrl+Shift+Tab (previous tab in every
 *    browser), Ctrl+Shift+Enter (one key from Claude Code's Ctrl+Enter), any Ctrl+Alt chord (AltGr on
 *    Swiss and German layouts), Escape and Tab (the shell's own).
 *
 * The skip link in front of the terminal names the chord (the shortcut registry maps Ctrl to Cmd on a Mac, so it carries no entry).
 */

/** What the user reads, in the skip link. */
export const TERMINAL_EXIT_KEY_LABEL = "Ctrl+Shift+.";

export function isTerminalExitChord(ev: Pick<KeyboardEvent, "code" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey"> & { key?: string }): boolean {
  // a letter on that physical key (Dvorak puts V there: Ctrl+Shift+V is the plain-text paste) is not our chord
  if (/^[a-z]$/i.test(ev.key ?? "")) return false;
  return ev.code === "Period" && ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey;
}

const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [tabindex]';

/** The first control after `from` in document order that Tab would reach; null when there is none. */
export function nextTabbableAfter(from: Element): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(TABBABLE)) {
    if (from.contains(el) || !(from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled || el.closest("[inert], [hidden], [aria-hidden='true']")) continue;
    if (typeof el.checkVisibility === "function" && !el.checkVisibility({ visibilityProperty: true })) continue;
    return el;
  }
  return null;
}

const leftAt = new WeakMap<Element, number>();

/**
 * True when the user left THIS terminal by keyboard within the last few seconds. The terminal's first-connect focus
 * asks before it focuses: a late connection must not pull focus back into the terminal the user just skipped.
 * Kept per terminal root, so leaving one task's terminal never changes how another one takes focus.
 */
export function leftTerminalRecently(root: Element | null | undefined, now = Date.now()): boolean {
  const at = root ? leftAt.get(root) : undefined;
  return at !== undefined && now - at < 5000;
}

/** Move focus past the terminal. With no control after it, focus is released so Tab starts at the top again. */
export function focusAfterTerminal(terminalRoot: Element | null): void {
  if (!terminalRoot) return;
  leftAt.set(terminalRoot, Date.now());
  const next = nextTabbableAfter(terminalRoot);
  if (next) {
    next.focus();
    if (document.activeElement === next) return;
  }
  // nothing after it, or the control refused focus: release it, so Tab never stays inside the terminal
  (document.activeElement as HTMLElement | null)?.blur();
}

/** Wrap xterm's custom key handler: the exit chord leaves the terminal, every other key goes to `inner`. */
export function withTerminalExit(inner: (ev: KeyboardEvent) => boolean, exit: () => void): (ev: KeyboardEvent) => boolean {
  return (ev) => {
    if (!isTerminalExitChord(ev)) return inner(ev);
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.type === "keydown" && !ev.repeat) exit();
    return false;
  };
}
