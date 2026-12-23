/*
 * stepDetailSlot - which step of the chat is selected, and where its detail goes (FR-01.86).
 *
 * The selection is an id only; the content stays with the chat. The info panel beside the chat (the Viewer of
 * MissionInfoSidebar) registers an empty host element per chat place, and the chat portals the detail into it.
 * A place without a panel beside it (phone, a tablet where Info is a tab, the enlarged chat) gets the detail in
 * place. It knows nothing about the chat (the fence test keeps `components/chat/` out of here).
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { useActiveChatPlace, type ChatPlace } from "./chatSlot";

export interface StepState {
  selected: string | null;
  /** Bumped when the selection asks to be brought into view (the running strip). */
  reveal: number;
  available: Partial<Record<ChatPlace, boolean>>;
  host: Partial<Record<ChatPlace, HTMLElement | null>>;
}

export class StepStore {
  private state: StepState = { selected: null, reveal: 0, available: {}, host: {} };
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
  select = (id: string, reveal = false): void => this.set({ selected: id, reveal: reveal ? this.state.reveal + 1 : this.state.reveal });
  clear = (): void => { if (this.state.selected !== null) this.set({ selected: null }); };
  setAvailable(place: ChatPlace, on: boolean): void {
    if (this.state.available[place] !== on) this.set({ available: { ...this.state.available, [place]: on } });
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

interface Panel {
  place: ChatPlace;
  /** There is room for the panel beside the chat at this place. */
  available: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  segment: string;
  setSegment: (segment: string) => void;
}

/**
 * The panel's side of it. While a step is selected and the chat is at `place`, the panel opens and shows the
 * Viewer; when that ends it returns to what it showed before. Collapsing the panel or switching it away from the
 * Viewer ends the selection, so nothing stays selected out of sight; asking for the step again (`reveal`) brings
 * the Viewer to the front. `dismiss` is for a file or document opened in the panel: it ends the selection and
 * keeps the panel as the new content needs it.
 */
export function useStepPanel({ place, available, open, setOpen, segment, setSegment }: Panel): { shown: boolean; hostRef: (el: HTMLElement | null) => void; dismiss: () => void } {
  const store = useStepStore();
  const active = useActiveChatPlace();
  const selected = useStepValue(store, (s) => s.selected);
  useLayoutEffect(() => {
    store.setAvailable(place, available);
    return () => store.setAvailable(place, false);
  }, [store, place, available]);
  const shown = selected !== null && available && active === place;
  const reveal = useStepValue(store, (s) => s.reveal);
  const before = useRef<{ open: boolean; segment: string } | null>(null);
  const asked = useRef<string | null>(null);
  const settled = useRef(false); // the Viewer was seen in front for this request: leaving it now is the user's doing
  const api = useRef({ open, segment, setOpen, setSegment });
  api.current = { open, segment, setOpen, setSegment };
  useEffect(() => {
    const now = api.current;
    if (shown) {
      const front = now.open && now.segment === "viewer";
      const request = `${selected}|${reveal}`;
      if (asked.current !== request) {
        asked.current = request;
        settled.current = front;
        before.current ??= { open: now.open, segment: now.segment };
        if (!now.open) now.setOpen(true);
        if (now.segment !== "viewer") now.setSegment("viewer");
      } else if (front) {
        settled.current = true;
      } else if (settled.current) {
        before.current = null; // the panel stays as the user left it
        store.clear();
      }
      return;
    }
    asked.current = null;
    const was = before.current;
    before.current = null;
    if (!was) return;
    if (now.segment === "viewer" && was.segment !== "viewer") now.setSegment(was.segment);
    if (!was.open) now.setOpen(false);
  }, [shown, selected, reveal, open, segment, store]);
  const dismiss = useCallback(() => {
    before.current = null;
    store.clear();
  }, [store]);
  const hostRef = useCallback((el: HTMLElement | null) => store.setHost(place, el), [store, place]);
  return { shown, hostRef, dismiss };
}
