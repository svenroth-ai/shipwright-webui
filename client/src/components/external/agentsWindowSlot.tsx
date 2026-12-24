/*
 * agentsWindowSlot - which Agents window belongs to each place the chat is shown at (FR-01.86).
 *
 * A host of an Agents window (the Mission tab, the Files & Chat right card) registers the opener of its
 * controller under its chat place; the chat asks the one of the place it is shown at. It knows nothing about
 * the chat (the fence test keeps `components/chat/` out of here).
 */
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { AgentOpen } from "../../hooks/useMissionAgents";
import { useActiveChatPlace, type ChatPlace } from "./chatSlot";

/** Opens the window on the first of `ids` that names an agent; `from` gets the focus back; `wanted` is asked again after a wait. */
export type OpenAgents = (ids: string[], from: HTMLElement, wanted: () => boolean) => Promise<AgentOpen>;
type Registry = Map<ChatPlace, OpenAgents>;

const AgentsWindowContext = createContext<Registry | null>(null);

export function AgentsWindowProvider({ children }: { children: ReactNode }) {
  const [registry] = useState<Registry>(() => new Map());
  return <AgentsWindowContext.Provider value={registry}>{children}</AgentsWindowContext.Provider>;
}

/** Registers the window of `place` while `enabled`; a no-op without a provider. */
export function useRegisterAgentsWindow(place: ChatPlace, openAgents: OpenAgents, enabled: boolean): void {
  const registry = useContext(AgentsWindowContext);
  const latest = useRef(openAgents);
  useLayoutEffect(() => { latest.current = openAgents; });
  useLayoutEffect(() => {
    if (!registry || !enabled) return undefined;
    const entry: OpenAgents = (ids, from, wanted) => latest.current(ids, from, wanted);
    registry.set(place, entry);
    return () => { if (registry.get(place) === entry) registry.delete(place); };
  }, [registry, place, enabled]);
}

/** The window of the active chat place; null = there is none, so the caller can act at once. */
export function useAgentsOpener(): (...args: Parameters<OpenAgents>) => Promise<AgentOpen> | null {
  const registry = useContext(AgentsWindowContext);
  const place = useActiveChatPlace();
  return useCallback((...args: Parameters<OpenAgents>) => registry?.get(place)?.(...args) ?? null, [registry, place]);
}
