/*
 * useReturnFocus — for a dialog that mounts when it opens and has no Radix
 * trigger: on close the keyboard focus goes back to the control that opened it
 * (found again by its test id, as the page may have re-rendered it).
 */
import { useEffect, useState } from "react";

export function useReturnFocus(): void {
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement.dataset.testid : undefined));
  useEffect(
    () => () => {
      if (opener === undefined) return;
      setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(opener)}"]`)?.focus(), 0);
    },
    [opener],
  );
}
