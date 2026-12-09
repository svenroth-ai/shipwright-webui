/*
 * Whether the component is still on screen, for work that finishes later (a
 * write answered after another finding was opened).
 */
import { useEffect, useRef } from "react";

export function useAliveRef() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}
