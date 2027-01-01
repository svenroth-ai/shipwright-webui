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
  // The control last pressed: its tooltip stays away until the pointer has left it (a menu may be open under it).
  const pressed = useRef<HTMLElement | null>(null);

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
      // The tooltip replaces the native one: two bubbles for one control would be the bug.
      if (el.hasAttribute("title")) el.removeAttribute("title");
      const open = () => {
        if (el.isConnected) setShown({ el, text });
      };
      if (delay > 0) timer.current = window.setTimeout(open, delay);
      else open();
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const target = resolveTooltipTarget(e.target);
      if (!target) return;
      if (target.el === current.current) return;
      if (target.el === pressed.current || target.el.getAttribute("aria-expanded") === "true") return;
      show(target.el, target.text, HOVER_DELAY_MS);
    };
    const onOut = (e: PointerEvent) => {
      const left = pressed.current;
      if (left && !(e.relatedTarget instanceof Node && left.contains(e.relatedTarget))) pressed.current = null;
      const el = current.current;
      if (el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) hide();
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = resolveTooltipTarget(e.target);
      if (!target || !target.el.matches(":focus-visible")) return;
      show(target.el, target.text, 0);
    };
    const onDown = (e: PointerEvent) => {
      pressed.current = resolveTooltipTarget(e.target)?.el ?? null;
      hide();
    };
    // Only a scroll that moves the control itself dismisses its tooltip; a streaming terminal or log pane must not.
    const onScroll = (e: Event) => {
      const el = current.current;
      if (el && (e.target === document || (e.target instanceof Node && e.target.contains(el)))) hide();
    };
    const onKey = (e: KeyboardEvent) => {
      // Escape closes it on purpose; Enter / Space acts on the control, which may rename or move it.
      // Either way it stays closed until the pointer leaves the control.
      if (e.key !== "Escape" && e.key !== "Enter" && e.key !== " ") return;
      pressed.current = current.current;
      hide();
    };
    const opts = { capture: true } as const;
    document.addEventListener("pointerover", onOver, opts);
    document.addEventListener("pointerout", onOut, opts);
    document.addEventListener("focusin", onFocusIn, opts);
    document.addEventListener("focusout", hide, opts);
    document.addEventListener("pointerdown", onDown, opts);
    document.addEventListener("keydown", onKey, opts);
    window.addEventListener("scroll", onScroll, opts);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("pointerover", onOver, opts);
      document.removeEventListener("pointerout", onOut, opts);
      document.removeEventListener("focusin", onFocusIn, opts);
      document.removeEventListener("focusout", hide, opts);
      document.removeEventListener("pointerdown", onDown, opts);
      document.removeEventListener("keydown", onKey, opts);
      window.removeEventListener("scroll", onScroll, opts);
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
    // A control in the top layer (a popover) would cover a bubble on the body.
    shown.el.closest("[popover]") ?? document.body,
  );
}
