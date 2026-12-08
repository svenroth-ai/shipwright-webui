/*
 * "Phone or tablet" for the board (FR-01.38): every width below the desktop
 * class, and a wide screen used by touch (a large iPad). A mouse desktop of
 * 1200px or more keeps today's board.
 */
import { useInputMode, useWidthClass } from "./useWidthClass";

export function useTouchLayout(): boolean {
  const width = useWidthClass();
  const input = useInputMode();
  return width !== "expanded" || input === "touch";
}
