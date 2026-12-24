/*
 * agentsWindowSlot - which Agents window belongs to each place the chat is shown at (FR-01.86).
 *
 * A host of an Agents window (the Mission tab, the Files & Chat right card) registers the `openFor` of its
 * controller under its chat place; the chat asks the one of the place it is shown at. It knows nothing about
 * the chat (the fence test keeps `components/chat/` out of here).
 */
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useActiveChatPlace, type ChatPlace } from "./chatSlot";

type OpenFor = (id?: string) => boolean;
type Registry = Map<ChatPlace, OpenFor>;

const AgentsWindowContext = createContext<Registry | null>(null);

export function AgentsWindowProvider({ children }: { children: ReactNode }) {
  const [registry] = useState<Registry>(() => new Map());
  return <AgentsWindowContext.Provider value={registry}>{children}</AgentsWindowContext.Provider>;
}

/** Registers the window of `place` while `enabled`; a no-op without a provider. */
export function useRegisterAgentsWindow(place: ChatPlace, openFor: OpenFor, enabled: boolean): void {
  const registry = useContext(AgentsWindowContext);
  const latest = useRef(openFor);
  useLayoutEffect(() => { latest.current = openFor; });
  useLayoutEffect(() => {
    if (!registry || !enabled) return undefined;
    const entry: OpenFor = (id) => latest.current(id);
    registry.set(place, entry);
    return () => { if (registry.get(place) === entry) registry.delete(place); };
  }, [registry, place, enabled]);
}

/** Opens the window of the active chat place on the first id it knows; false = nothing opened. */
export function useAgentsOpener(): (ids: string[]) => boolean {
  const registry = useContext(AgentsWindowContext);
  const place = useActiveChatPlace();
  return useCallback(
    (ids: string[]) => {
      const openFor = registry?.get(place);
      return openFor !== undefined && ids.some((id) => openFor(id));
    },
    [registry, place],
  );
}
