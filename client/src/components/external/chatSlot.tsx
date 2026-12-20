/*
 * chatSlot - one element, two display places (FR-01.86, unit 3c, R-1 to R-5, R-14).
 *
 * The chat of a task is created once (TaskCenterPane portals it into the ONE container this
 * module owns). The container is attached to whichever place is visible: "home" (the centre
 * card of the Files & Chat tab) or "mission" (the middle column of the Mission tab). React sees one
 * position, so nothing remounts and nothing is lost on a switch.
 *
 * DOM contract: place boxes render no React children; this module only ever moves or removes the
 * container element itself (never its children), in layout effects, so an empty card never paints.
 * It knows nothing about the chat (the fence test keeps `components/chat/` out of here).
 * It is for the chat only: a second component using it needs its own decision (guard 3).
 */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode, type RefCallback } from "react";

export type ChatPlace = "home" | "mission";

/** The Mission place is active only while registered AND shown; everything else is home (R-5). */
export function activePlace(places: { mission?: { shown: boolean } | null }): ChatPlace {
  return places.mission?.shown ? "mission" : "home";
}

interface Entry { el: HTMLElement; shown: boolean }
type MovableParent = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void };

/** R-4: `moveBefore` keeps focus and scroll by itself where the browser has it, else `appendChild`. */
function moveInto(parent: MovableParent, node: HTMLElement): void {
  if (typeof parent.moveBefore === "function" && node.isConnected && parent.isConnected) {
    try {
      parent.moveBefore(node, null);
      return;
    } catch {
      // not movable in this state: fall through to the plain move
    }
  }
  parent.appendChild(node);
}

class SlotStore {
  private entries = new Map<ChatPlace, Entry>();
  private container: HTMLElement | null = null;
  private active: ChatPlace = "home";
  private listeners = new Set<() => void>();

  getContainer = (): HTMLElement => {
    if (!this.container) {
      const c = document.createElement("div");
      c.setAttribute("data-chat-slot", "");
      c.style.cssText = "position:absolute;inset:0;";
      this.container = c;
    }
    return this.container;
  };
  getActive = (): ChatPlace => this.active;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  register(place: ChatPlace, el: HTMLElement, shown: boolean): () => void {
    this.entries.set(place, { el, shown });
    this.sync();
    return () => {
      if (this.entries.get(place)?.el !== el) return;
      this.entries.delete(place);
      this.sync(); // still inside the layout phase of the cleanup: the container leaves before the box does
    };
  }

  setShown(place: ChatPlace, shown: boolean): void {
    const e = this.entries.get(place);
    if (!e || e.shown === shown) return;
    e.shown = shown;
    this.sync();
  }

  /** The container goes to the active place; the focus (and caret) inside it is put back best effort (R-7). */
  sync(): void {
    const next = activePlace({ mission: this.entries.get("mission") });
    const target = this.entries.get(next)?.el ?? this.entries.get("home")?.el;
    const c = this.container;
    if (c && target && c.parentNode !== target) {
      const focused = document.activeElement instanceof HTMLElement && c.contains(document.activeElement) ? document.activeElement : null;
      const range = focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] as const : null;
      moveInto(target, c);
      if (focused && document.activeElement !== focused) {
        focused.focus({ preventScroll: true });
        if (range && range[0] !== null && range[1] !== null && (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement)) focused.setSelectionRange(range[0], range[1], range[2] ?? undefined);
      }
    }
    if (next !== this.active) {
      this.active = next;
      this.listeners.forEach((fn) => fn());
    }
  }

  dispose(): void {
    this.container?.remove();
  }
}

const SlotContext = createContext<SlotStore | null>(null);
const NO_SUBSCRIBE = (): (() => void) => () => undefined;

/** Mounted unconditionally in the outer task page (R-1); one store per page mount and task (R-2). */
export function ChatSlotProvider({ scope, children }: { scope: string | undefined; children: ReactNode }) {
  const store = useMemo(() => new SlotStore(), [scope]); // eslint-disable-line react-hooks/exhaustive-deps -- a new task gets a new container
  useEffect(() => {
    store.sync(); // StrictMode: the simulated cleanup below removed the container, the registered places bring it back
    return () => store.dispose(); // never nulls the container: a remount reuses it
  }, [store]);
  return <SlotContext.Provider value={store}>{children}</SlotContext.Provider>;
}

/** Ref callback for the box of one place; `shown` is the place's own visibility. A no-op without a provider. */
export function useChatSlotPlace(place: ChatPlace, shown: boolean): RefCallback<HTMLElement> {
  const store = useContext(SlotContext);
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!store || !el) return undefined;
    return store.register(place, el, shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` is pushed by the effect below
  }, [store, place, el]);
  useLayoutEffect(() => { store?.setShown(place, shown); }, [store, place, shown, el]);
  return setEl;
}

/** The one container the chat is portalled into; null without a provider or while not wanted. Created lazily (R-1). */
export function useChatSlotContainer(wanted: boolean): HTMLElement | null {
  const store = useContext(SlotContext);
  return store && wanted ? store.getContainer() : null;
}

/** The place the container is in now; "home" without a provider. */
export function useActiveChatPlace(): ChatPlace {
  const store = useContext(SlotContext);
  return useSyncExternalStore(store ? store.subscribe : NO_SUBSCRIBE, store ? store.getActive : () => "home");
}

const HOME = (): ChatPlace => "home";
/** A stable getter for the place the container is in RIGHT NOW. A render can lag one commit behind a move; a reader that must not act on a stale place compares against this. */
export function useLiveChatPlace(): () => ChatPlace {
  const store = useContext(SlotContext);
  return store ? store.getActive : HOME;
}
