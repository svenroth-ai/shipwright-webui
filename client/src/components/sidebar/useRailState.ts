import { useCallback, useState } from "react";

import { useInputMode, useWidthClass } from "../../hooks/useWidthClass";
import { useLocalStorage } from "../../hooks/useLocalStorage";

/**
 * Desktop (expanded + mouse) rail preference, persisted across reloads;
 * default expanded.
 */
export const SIDEBAR_COLLAPSED_STORAGE_KEY = "shipwright:sidebar-collapsed";
/** Tablet / touch choice: "icon rail by default", remembered for the session. */
export const RAIL_EXPANDED_SESSION_KEY = "shipwright:nav-rail-expanded";

function readSession(): boolean {
  try {
    return sessionStorage.getItem(RAIL_EXPANDED_SESSION_KEY) === "true";
  } catch {
    return false;
  }
}

/** `[railed, setRailed]` for the inline sidebar at medium and expanded widths. */
export function useRailState(): readonly [boolean, (railed: boolean) => void] {
  const width = useWidthClass();
  const input = useInputMode();
  const railByDefault = width !== "expanded" || input === "touch";

  const [desktopCollapsed, setDesktopCollapsed] = useLocalStorage<boolean>(
    SIDEBAR_COLLAPSED_STORAGE_KEY,
    false,
  );
  const [sessionExpanded, setSessionExpanded] = useState<boolean>(readSession);

  const setRailed = useCallback(
    (railed: boolean) => {
      if (!railByDefault) {
        setDesktopCollapsed(railed);
        return;
      }
      setSessionExpanded(!railed);
      try {
        sessionStorage.setItem(RAIL_EXPANDED_SESSION_KEY, String(!railed));
      } catch {
        /* private mode: the choice lasts until the component unmounts */
      }
    },
    [railByDefault, setDesktopCollapsed],
  );

  return [railByDefault ? !sessionExpanded : desktopCollapsed, setRailed] as const;
}
