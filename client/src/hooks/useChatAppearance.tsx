/*
 * useChatAppearance - the resolved appearance of the chat (FR-01.86, E-2): the terminal's one
 * Appearance setting, resolved by the same functions, re-resolved on the same four signals
 * (lib/useAppearanceSignals.ts). It lives here, not in components/chat/, so the cards around the
 * chat (TaskCenterPane, MissionChatMiddle) can use it without breaking the import fence.
 *
 * ONE resolution per task page: <ChatAppearanceProvider> sits above both places of the chat, owns the
 * single listener set and the single Claude-theme fetch, and everything below reads its value with
 * useSharedChatAppearance(). A reader with no provider above it (a test, a lone pane) resolves for itself.
 */
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

import type { ResolvedAppearance } from "../components/terminal/terminal-theme";
import { resolveAppearanceNow } from "../lib/resolveAppearanceNow";
import { useAppearanceSignals } from "../lib/useAppearanceSignals";

export const ChatAppearanceContext = createContext<ResolvedAppearance | null>(null);

/** `enabled = false` listens to nothing (the task is shown as a terminal); the value is still a valid resolution. */
export function useChatAppearance(enabled = true): ResolvedAppearance {
  const [appearance, setAppearance] = useState<ResolvedAppearance>(resolveAppearanceNow);
  useAppearanceSignals(useCallback(() => setAppearance(resolveAppearanceNow()), []), enabled);
  return appearance;
}

/** The provided resolution when there is one (no second listener), otherwise this reader's own. */
export function useSharedChatAppearance(enabled = true): ResolvedAppearance {
  const provided = useContext(ChatAppearanceContext);
  const own = useChatAppearance(provided === null && enabled);
  return provided ?? own;
}

/** The one resolution of a task page. */
export function ChatAppearanceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const appearance = useChatAppearance(enabled);
  return <ChatAppearanceContext.Provider value={appearance}>{children}</ChatAppearanceContext.Provider>;
}

/** The appearance of the surrounding chat; resolved on the spot where none is provided (a menu in a test). */
export function useChatAppearanceValue(): ResolvedAppearance {
  return useContext(ChatAppearanceContext) ?? resolveAppearanceNow();
}
