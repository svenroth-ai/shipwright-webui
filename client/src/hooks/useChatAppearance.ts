/*
 * useChatAppearance - the resolved appearance of the chat (FR-01.86, E-2): the terminal's one
 * Appearance setting, resolved by the same functions, re-resolved on the same four signals
 * (lib/useAppearanceSignals.ts). It lives here, not in components/chat/, so the card around the
 * chat (TaskCenterPane, MissionChatMiddle) can use it without breaking the import fence.
 */
import { createContext, useCallback, useContext, useState } from "react";

import type { ResolvedAppearance } from "../components/terminal/terminal-theme";
import { resolveAppearanceNow } from "../lib/resolveAppearanceNow";
import { useAppearanceSignals } from "../lib/useAppearanceSignals";

/** Provided by the first owner (the pane or the card around it), so one chat listens once. */
export const ChatAppearanceContext = createContext<ResolvedAppearance | null>(null);

/** `enabled = false` listens to nothing (the task is shown as a terminal); the value is still a valid resolution. */
export function useChatAppearance(enabled = true): ResolvedAppearance {
  const [appearance, setAppearance] = useState<ResolvedAppearance>(resolveAppearanceNow);
  useAppearanceSignals(useCallback(() => setAppearance(resolveAppearanceNow()), []), enabled);
  return appearance;
}

/** The appearance of the surrounding chat; resolved on the spot where none is provided (a menu in a test). */
export function useChatAppearanceValue(): ResolvedAppearance {
  return useContext(ChatAppearanceContext) ?? resolveAppearanceNow();
}
