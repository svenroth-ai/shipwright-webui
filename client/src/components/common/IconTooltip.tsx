/*
 * IconTooltipLayer — the ONE hover / focus tooltip of every icon-only control
 * (design-check A5). Mounted once in the shell; it listens on the document, so a
 * new icon-only button gets its text without any wiring. Rules:
 *   - text = the accessible name (or `data-tooltip`), see lib/iconTooltip.ts
 *   - mouse hover after a short delay, keyboard focus at once (`:focus-visible`)
 *   - never on touch: a tap is not a hover and a tapped button is not keyboard-focused
 *   - Escape dismisses it without stopping the key, so a dialog still closes
 *   - it adds no ARIA and moves no focus, so Radix menu triggers, focus return and
 *     the terminal's keys are untouched
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { placeTooltip, resolveTooltipTarget, type Placement } from "../../lib/iconTooltip";

const HOVER_DELAY_MS = 350;

interface Shown {
  el: HTMLElement;
  text: string;
}

export function IconTooltipLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const current = useRef<HTMLElement | null>(null);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    current.current = null;
    setShown(null);
    setPlace(null);
  }, []);

  useEffect(() => {
    const show = (el: HTMLElement, text: string, delay: number) => {
      window.clearTimeout(timer.current);
      current.current = el;
      const open = () => setShown({ el, text });
      if (delay > 0) timer.current = window.setTimeout(open, delay);
      else open();
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const target = resolveTooltipTarget(e.target);
      if (!target) return;
      if (target.el === current.current) return;
      show(target.el, target.text, HOVER_DELAY_MS);
    };
    const onOut = (e: PointerEvent) => {
      const el = current.current;
      if (el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) hide();
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = resolveTooltipTarget(e.target);
      if (!target || !target.el.matches(":focus-visible")) return;
      show(target.el, target.text, 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const opts = { capture: true } as const;
    document.addEventListener("pointerover", onOver, opts);
    document.addEventListener("pointerout", onOut, opts);
    document.addEventListener("focusin", onFocusIn, opts);
    document.addEventListener("focusout", hide, opts);
    document.addEventListener("pointerdown", hide, opts);
    document.addEventListener("keydown", onKey, opts);
    window.addEventListener("scroll", hide, opts);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("pointerover", onOver, opts);
      document.removeEventListener("pointerout", onOut, opts);
      document.removeEventListener("focusin", onFocusIn, opts);
      document.removeEventListener("focusout", hide, opts);
      document.removeEventListener("pointerdown", hide, opts);
      document.removeEventListener("keydown", onKey, opts);
      window.removeEventListener("scroll", hide, opts);
      window.removeEventListener("blur", hide);
    };
  }, [hide]);

  // The control may be re-rendered away (a menu closing, a row leaving): drop its tooltip with it.
  useEffect(() => {
    if (!shown) return;
    const id = window.setInterval(() => {
      if (!shown.el.isConnected) hide();
    }, 400);
    return () => window.clearInterval(id);
  }, [shown, hide]);

  useLayoutEffect(() => {
    if (!shown || !bubble.current) return;
    const box = bubble.current.getBoundingClientRect();
    setPlace(placeTooltip(shown.el.getBoundingClientRect(), { width: box.width, height: box.height }, { width: window.innerWidth, height: window.innerHeight }));
  }, [shown]);

  if (!shown) return null;
  return createPortal(
    <div
      ref={bubble}
      role="tooltip"
      className="icon-tooltip"
      data-testid="icon-tooltip"
      data-for={shown.el.getAttribute("data-testid") ?? undefined}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
    >
      {shown.text}
    </div>,
    document.body,
  );
}
