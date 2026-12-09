/*
 * Writes `data-modality="keyboard" | "pointer"` onto <html> so CSS can show a
 * focus ring only when a keyboard moved the focus (FR-01.38): a dialog that
 * opens by a tap focuses its first button on its own and must not draw a ring
 * around it. A key press switches to keyboard, any touch or click back.
 */
import { useEffect } from "react";

const KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

export function useInputModality(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.modality = "pointer";
    const onKey = (e: KeyboardEvent) => {
      if (KEYS.has(e.key)) root.dataset.modality = "keyboard";
    };
    const onPointer = () => {
      root.dataset.modality = "pointer";
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);
}
