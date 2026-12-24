/*
 * stepDetailSlot - which step of the chat is selected, and where its detail goes (FR-01.86).
 *
 * The selection is an id only; the content stays with the chat. The info panel beside the chat (the Viewer of
 * MissionInfoSidebar) registers an empty host element per chat place, and the chat portals the detail into it.
 * A place without a panel beside it (phone, a tablet where Info is a tab, the enlarged chat) gets the detail in
 * place. It knows nothing about the chat (the fence test keeps `components/chat/` out of here).
 */
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { useActiveChatPlace, type ChatPlace } from "./chatSlot";

export interface StepState {
  selected: string | null;
  /** The selection was made from outside the steps (the running strip), not on a step line. */
  outside: boolean;
  /** A pending "bring into view" (the running strip), for one step; consumed by the line that acts on it. */
  reveal: { id: string; nonce: number } | null;
  available: Partial<Record<ChatPlace, boolean>>;
  /** The panel at this place draws itself for the selected step. */
  shown: Partial<Record<ChatPlace, boolean>>;
  host: Partial<Record<ChatPlace, HTMLElement | null>>;
}

export class StepStore {
  private state: StepState = { selected: null, outside: false, reveal: null, available: {}, shown: {}, host: {} };
  private nonce = 0;
  private feeds = 0;
  private listeners = new Set<() => void>();
  constructor(readonly scope: string | undefined) {}

  get = (): StepState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private set(patch: Partial<StepState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  /** The control outside the steps that selected one (the running strip); the focus goes back to it on close. */
  private opener: HTMLElement | null = null;
  select = (id: string, reveal = false, opener: HTMLElement | null = null): void => {
    this.opener = opener;
    this.set({ selected: id, outside: opener !== null, reveal: reveal ? { id, nonce: ++this.nonce } : null });
  };
  /** The opener of the current selection if it is still on the page; asked once. */
  takeOpener = (): HTMLElement | null => {
    const el = this.opener;
    this.opener = null;
    return el?.isConnected ? el : null;
  };
  clear = (): void => { if (this.state.selected !== null) this.set({ selected: null, outside: false, reveal: null }); };
  consumeReveal = (): void => { if (this.state.reveal !== null) this.set({ reveal: null }); };
  /**
   * The component that renders the steps holds the selection: when the last one unmounts (terminal view, refused
   * connection) the selection ends. Checked a microtask later, so StrictMode's unmount-and-remount keeps it.
   */
  holdFeed = (): (() => void) => {
    this.feeds += 1;
    return () => {
      this.feeds -= 1;
      queueMicrotask(() => { if (this.feeds === 0) this.clear(); });
    };
  };
  setAvailable(place: ChatPlace, on: boolean): void {
    if (this.state.available[place] !== on) this.set({ available: { ...this.state.available, [place]: on } });
  }
  setShown(place: ChatPlace, on: boolean): void {
    if ((this.state.shown[place] ?? false) !== on) this.set({ shown: { ...this.state.shown, [place]: on } });
  }
  setHost(place: ChatPlace, el: HTMLElement | null): void {
    if ((this.state.host[place] ?? null) !== el) this.set({ host: { ...this.state.host, [place]: el } });
  }
}

const StepContext = createContext<StepStore | null>(null);

/** One store per task page; where one already exists above, it is used. */
export function StepSelectionProvider({ scope, children }: { scope: string | undefined; children: ReactNode }) {
  const above = useContext(StepContext);
  const own = useMemo(() => new StepStore(scope), [scope]);
  return <StepContext.Provider value={above ?? own}>{children}</StepContext.Provider>;
}

/** The page's store; without a provider (a component on its own) a private one. */
export function useStepStore(): StepStore {
  const above = useContext(StepContext);
  const [own] = useState(() => new StepStore(undefined));
  return above ?? own;
}

export function useStepValue<T>(store: StepStore, pick: (s: StepState) => T): T {
  return useSyncExternalStore(store.subscribe, () => pick(store.get()));
}

/**
 * The panel's side of it. While a step is selected and the chat is at `place`, `shown` is true: the panel then
 * DRAWS itself open on the Viewer. Nothing is written to its own open or segment state, so nothing is persisted
 * and there is nothing to restore when the selection ends or the panel unmounts. The panel's own controls end
 * the selection (`dismiss`) when the user collapses it or leaves the Viewer.
 */
export function useStepPanel(place: ChatPlace, available: boolean): { shown: boolean; hostRef: (el: HTMLElement | null) => void; dismiss: () => void } {
  const store = useStepStore();
  const active = useActiveChatPlace();
  const selected = useStepValue(store, (s) => s.selected);
  const shown = selected !== null && available && active === place;
  useLayoutEffect(() => {
    store.setAvailable(place, available);
    return () => store.setAvailable(place, false);
  }, [store, place, available]);
  useLayoutEffect(() => {
    store.setShown(place, shown);
    return () => store.setShown(place, false);
  }, [store, place, shown]);
  const hostRef = useCallback((el: HTMLElement | null) => store.setHost(place, el), [store, place]);
  return { shown, hostRef, dismiss: store.clear };
}
