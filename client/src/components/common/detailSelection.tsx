/*
 * Which list entry has its details open, and where they show (FR-01.38): a panel
 * right of the list on a desktop or a tablet held sideways, a bottom sheet on a
 * phone or a tablet held upright. One entry at a time, held by the page, so the
 * open details survive turning the device. Without a provider (a card rendered
 * on its own) each entry keeps its own open state and uses the sheet.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export interface DetailHostValue {
  selected: string | null;
  open: (key: string) => void;
  /** Closes the details only while `key` is still the open entry: a late reply never closes another one. */
  close: (key: string) => void;
  /** The panel's element when details show beside the list, else null. */
  panel: HTMLElement | null;
  /** Called by a mounted detail; returns the undo. */
  register: () => () => void;
}

const DetailContext = createContext<DetailHostValue | null>(null);

export const useDetailHost = (): DetailHostValue | null => useContext(DetailContext);

export function useDetailSelection(key: string): { open: boolean; setOpen: (open: boolean) => void } {
  const host = useDetailHost();
  const [local, setLocal] = useState(false);
  if (!host) return { open: local, setOpen: setLocal };
  return {
    open: host.selected === key,
    setOpen: (open) => (open ? host.open(key) : host.close(key)),
  };
}

export function DetailProvider({
  selected,
  onSelect,
  panel,
  children,
}: {
  selected: string | null;
  onSelect: (key: string | null) => void;
  panel: HTMLElement | null;
  children: ReactNode;
}) {
  const mounted = useRef(0);
  const current = useRef(selected);
  current.current = selected;
  // An entry that left the list (decided, filtered, folded away) closes its details.
  useEffect(() => {
    if (selected !== null && mounted.current === 0) onSelect(null);
  });
  const value = useMemo<DetailHostValue>(
    () => ({
      selected,
      open: onSelect,
      close: (key) => {
        if (current.current === key) onSelect(null);
      },
      panel,
      register: () => {
        mounted.current += 1;
        return () => {
          mounted.current -= 1;
        };
      },
    }),
    [selected, onSelect, panel],
  );
  return <DetailContext.Provider value={value}>{children}</DetailContext.Provider>;
}
