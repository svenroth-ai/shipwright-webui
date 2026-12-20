/*
 * resolveAppearanceNow - the appearance (light / dark) right now, from the stored preference, the
 * cached Claude theme and the OS signal (FR-01.44, FR-01.86). Shared by the terminal and the chat,
 * so both resolve the one setting the same way.
 */
import type { ResolvedAppearance } from "../components/terminal/terminal-theme";
import { resolveAppearance } from "./terminalAppearance";
import { getAppearancePref, getCachedClaudeTheme } from "./terminalPrefs";

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

/** Synchronously resolve the appearance from the current prefs + cached Claude theme + OS signal. */
export function resolveAppearanceNow(): ResolvedAppearance {
  return resolveAppearance({ pref: getAppearancePref(), claudeTheme: getCachedClaudeTheme(), systemPrefersDark: systemPrefersDark() });
}
