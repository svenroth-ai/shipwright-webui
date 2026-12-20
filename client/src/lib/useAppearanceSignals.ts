/*
 * useAppearanceSignals - the four signals that can change the resolved appearance (FR-01.44, FR-01.86),
 * wired once for the terminal and the chat:
 *   1. Claude-theme fetch on mount and when the tab becomes visible again (the user may have run
 *      `/theme`) - refreshes the cache that `auto` mirrors.
 *   2. Settings toggle in THIS tab (custom TERMINAL_PREFS_CHANGED_EVENT).
 *   3. Settings toggle in ANOTHER tab (`storage` event).
 *   4. OS light/dark change (`prefers-color-scheme`).
 * `onSignal` is called after each; the caller re-resolves and decides whether anything changed.
 */
import { useEffect, useRef } from "react";

import { fetchClaudeTheme } from "./terminalAppearanceApi";
import { setCachedClaudeTheme, TERMINAL_PREFS_CHANGED_EVENT } from "./terminalPrefs";

export function useAppearanceSignals(onSignal: () => void, enabled = true): void {
  const latest = useRef(onSignal);
  latest.current = onSignal;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const reapply = (): void => latest.current();
    reapply(); // `enabled` just turned true: whatever changed while nobody listened is picked up now

    const refreshClaudeTheme = (): void => {
      void fetchClaudeTheme().then(({ theme }) => {
        if (cancelled) return;
        setCachedClaudeTheme(theme);
        reapply();
      });
    };
    refreshClaudeTheme();

    const onStorage = (e: StorageEvent): void => {
      if (e.key === null || e.key.startsWith("shipwright.terminal.")) reapply();
    };
    window.addEventListener(TERMINAL_PREFS_CHANGED_EVENT, reapply);
    window.addEventListener("storage", onStorage);

    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", reapply);

    // Gated on `visibilitychange` to visible rather than raw `focus`: no fetch + storage write on every window focus.
    const onVisible = (): void => {
      if (document.visibilityState === "visible") refreshClaudeTheme();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.removeEventListener(TERMINAL_PREFS_CHANGED_EVENT, reapply);
      window.removeEventListener("storage", onStorage);
      mq?.removeEventListener?.("change", reapply);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);
}
