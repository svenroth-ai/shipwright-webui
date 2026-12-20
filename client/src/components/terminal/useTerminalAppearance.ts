/*
 * useTerminalAppearance — live light/dark re-theming for the embedded
 * terminal (iterate-2026-07-06-terminal-theme-modes, FR-01.44).
 *
 * The initial palette is set at Terminal creation
 * (`createEmbeddedXterm(container, resolveAppearanceNow())`) so there is no
 * flash. This hook keeps the OPEN terminal in sync afterwards — no remount,
 * WS/scrollback preserved (Architecture rule 21) — by re-resolving and, when
 * it changes, reassigning a fresh ITheme (VS Code's `_updateTheme` pattern).
 *
 * It re-resolves on four signals:
 *   1. Claude-theme fetch on mount + on window focus (the user may have run
 *      `/theme` in the terminal) — refreshes the cache that `auto` mirrors.
 *   2. Settings toggle in THIS tab (custom `TERMINAL_PREFS_CHANGED_EVENT`).
 *   3. Settings toggle in ANOTHER tab (`storage` event).
 *   4. OS light/dark change (`prefers-color-scheme` media query).
 */

import { useRef, type RefObject } from "react";
import type { Terminal } from "@xterm/xterm";

import type { ResolvedAppearance } from "./terminal-theme";
import { buildXtermTheme } from "./xterm-theme-options";
import { resolveAppearanceNow } from "../../lib/resolveAppearanceNow";
import { useAppearanceSignals } from "../../lib/useAppearanceSignals";

export { resolveAppearanceNow };

/** Reassign a FRESH ITheme (the WebGL addon repaints via onChangeColors);
 *  a full refresh is the belt-and-suspenders against the atlas-staleness
 *  class this codebase has fought (webgl-atlas-repaint.ts / PR #175). */
export function applyAppearance(
  term: Terminal,
  appearance: ResolvedAppearance,
): void {
  term.options.theme = buildXtermTheme(appearance);
  try {
    term.refresh(0, term.rows - 1);
  } catch {
    /* renderer not ready — a later fit/refresh will catch up */
  }
}

export function useTerminalAppearance(
  termRef: RefObject<Terminal | null>,
  disposedRef: RefObject<boolean>,
): void {
  const currentRef = useRef<ResolvedAppearance>(resolveAppearanceNow());

  // The four signals are wired in lib/useAppearanceSignals.ts (shared with the chat).
  useAppearanceSignals(() => {
    const term = termRef.current;
    if (!term || disposedRef.current) return;
    const next = resolveAppearanceNow();
    if (next === currentRef.current) return;
    currentRef.current = next;
    applyAppearance(term, next);
  });
}
