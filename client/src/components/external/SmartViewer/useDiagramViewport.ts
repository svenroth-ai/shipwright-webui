/*
 * Zoom, drag and start position of a drawn diagram inside its scroll box. Zooming only sets a CSS transform
 * on the drawn SVG (and the size of the box around it, so the scrollbars stay true); mermaid is never asked
 * again. Moving is scrolling: the mouse drags, a finger pans natively, two fingers pinch.
 */
import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";

const MAX_SCALE = 4;
const MIN_SCALE = 0.1;
const START_MARGIN = 24;
export const ZOOM_STEP = 1.25;

/** For a drawing sized in percent: what it measured on screen before the first zoom. */
const onScreen = new WeakMap<Element, { w: number; h: number }>();

/** The size that counts as 100%. Pie, mindmap and others say width="100%": their size on screen is it. */
function naturalSize(content: HTMLElement): { w: number; h: number } | null {
  const svg = content.querySelector("svg");
  if (!svg) return null;
  const box = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const length = (name: string) => {
    const value = svg.getAttribute(name) ?? "";
    return value.includes("%") ? Number.NaN : parseFloat(value);
  };
  let w = length("width");
  let h = length("height");
  if (!(w > 0)) {
    // Not zoomed: measure now (the box may have been widened since). Zoomed: keep what was measured.
    if (!content.style.transform) {
      const seen = svg.getBoundingClientRect().width;
      onScreen.set(svg, seen > 0 ? { w: seen, h: (seen * box[3]) / box[2] } : { w: box[2], h: box[3] });
    }
    const kept = onScreen.get(svg);
    w = kept?.w ?? box[2];
    h = kept?.h ?? box[3];
  }
  if (!(h > 0)) h = (w * box[3]) / box[2];
  return w > 0 && h > 0 ? { w, h } : null;
}

/** The node the source names first (mermaid numbers node ids in that order), else whatever is drawn first. */
function firstNode(content: HTMLElement): Element | null {
  const order = (el: Element) => Number(/-(\d+)$/.exec(el.id)?.[1] ?? Number.MAX_SAFE_INTEGER);
  const nodes = [...content.querySelectorAll("g.node")].sort((a, b) => order(a) - order(b));
  return nodes[0] ?? content.querySelector(".actor, text");
}

export function useDiagramViewport(
  viewportRef: RefObject<HTMLDivElement | null>,
  sizerRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
  /** Called before the first zoom step, so "fit to width" lets go of the drawing. */
  onZoom: () => void,
) {
  const scale = useRef(1);
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;

  /** There is something to move: the drawing overflows its box, or it was zoomed in. */
  const movable = useCallback(() => {
    const vp = viewportRef.current;
    return !!vp && (scale.current > 1 || vp.scrollWidth > vp.clientWidth || vp.scrollHeight > vp.clientHeight);
  }, [viewportRef]);

  const apply = useCallback(
    (next: number) => {
      const sizer = sizerRef.current;
      const content = contentRef.current;
      if (!sizer || !content) return;
      const size = naturalSize(content);
      scale.current = next;
      if (viewportRef.current) viewportRef.current.style.cursor = "";
      // At 100% nothing is set: the drawing lies in the page as mermaid made it.
      const zoomed = next !== 1 && size !== null;
      Object.assign(sizer.style, zoomed ? { width: `${size.w * next}px`, height: `${size.h * next}px`, overflow: "hidden" } : { width: "", height: "", overflow: "" });
      Object.assign(content.style, zoomed ? { width: `${size.w}px`, transformOrigin: "0 0", transform: `scale(${next})` } : { width: "", transformOrigin: "", transform: "" });
    },
    [viewportRef, sizerRef, contentRef],
  );

  /** Scales by `factor`, keeping the point under (clientX, clientY) - default: the middle of the box - in place. */
  const zoomBy = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const vp = viewportRef.current;
      const content = contentRef.current;
      const size = content && naturalSize(content);
      if (!vp || !content || !size) return;
      const box = vp.getBoundingClientRect();
      const x = clientX ?? box.left + vp.clientWidth / 2;
      const y = clientY ?? box.top + vp.clientHeight / 2;
      const before = content.querySelector("svg")!.getBoundingClientRect();
      // In "fit to width" the drawing is scaled by CSS, not by us: start from what is on screen.
      const current = before.width > 0 ? before.width / size.w : scale.current;
      const floor = Math.min(MIN_SCALE, vp.clientWidth / size.w || MIN_SCALE, vp.clientHeight / size.h || MIN_SCALE);
      const next = Math.min(MAX_SCALE, Math.max(floor, current * factor));
      const px = (x - before.left) / current;
      const py = (y - before.top) / current;
      onZoomRef.current();
      apply(next);
      const after = content.querySelector("svg")!.getBoundingClientRect();
      vp.scrollLeft += after.left + px * next - x;
      vp.scrollTop += after.top + py * next - y;
    },
    [viewportRef, contentRef, apply],
  );

  /** Scrolls so the first node can be seen. A drawing that already shows it is left where it is. */
  const toStart = useCallback(() => {
    const vp = viewportRef.current;
    const content = contentRef.current;
    if (!vp || !content) return;
    const place = () => {
      vp.scrollLeft = 0;
      vp.scrollTop = 0;
      const node = firstNode(content);
      if (!node) return;
      // The first node goes to the top left of the box, as far as the drawing can scroll.
      const box = vp.getBoundingClientRect();
      const at = node.getBoundingClientRect();
      const left = at.left - box.left;
      const top = at.top - box.top;
      if (vp.scrollWidth > vp.clientWidth) vp.scrollLeft = left - START_MARGIN;
      if (vp.scrollHeight > vp.clientHeight) vp.scrollTop = top - START_MARGIN;
    };
    if (vp.clientWidth > 0 || typeof ResizeObserver === "undefined") return place();
    // Drawn in a pane that is not shown yet: place it when the box gets a size.
    const watch = new ResizeObserver(() => {
      if (vp.clientWidth === 0) return;
      watch.disconnect();
      place();
    });
    watch.observe(vp);
  }, [viewportRef, contentRef]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    // A plain wheel keeps scrolling; with Ctrl or Cmd (also a trackpad pinch) it zooms.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.0025), e.clientX, e.clientY);
    };
    let spread = 0;
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const lift = () => {
      spread = 0;
    };
    const touch = (e: TouchEvent) => {
      if (e.touches.length !== 2) {
        spread = 0;
        return;
      }
      e.preventDefault();
      const now = gap(e.touches);
      if (spread > 0 && now > 0) zoomBy(now / spread, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
      spread = now;
    };
    let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
    let dragged = false;
    const down = (e: PointerEvent) => {
      dragged = false;
      const box = vp.getBoundingClientRect();
      // Not on a scrollbar; a finger or pen scrolls natively; a drawing that fits keeps selectable text.
      if (!movable() || e.pointerType !== "mouse" || e.button !== 0 || e.clientX - box.left >= vp.clientWidth || e.clientY - box.top >= vp.clientHeight) return;
      drag = { x: e.clientX, y: e.clientY, left: vp.scrollLeft, top: vp.scrollTop, moved: false };
      e.preventDefault(); // no text selection while moving
      vp.focus({ preventScroll: true });
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      if (!(e.buttons & 1)) return up(); // released where we could not see it
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) vp.setPointerCapture?.(e.pointerId);
      drag.moved = true;
      vp.style.cursor = "grabbing";
      vp.scrollLeft = drag.left - dx;
      vp.scrollTop = drag.top - dy;
    };
    const up = () => {
      dragged = drag?.moved ?? false;
      drag = null;
      vp.style.cursor = "";
    };
    const hover = () => {
      if (!drag) vp.style.cursor = movable() ? "grab" : "";
    };
    // A drag that ends on a linked node is not a click on it.
    const click = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };
    vp.addEventListener("wheel", wheel, { passive: false });
    vp.addEventListener("touchstart", touch, { passive: false });
    vp.addEventListener("touchmove", touch, { passive: false });
    vp.addEventListener("touchend", lift);
    vp.addEventListener("touchcancel", lift);
    vp.addEventListener("pointerover", hover);
    vp.addEventListener("pointerdown", down);
    vp.addEventListener("click", click, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      vp.removeEventListener("wheel", wheel);
      vp.removeEventListener("touchstart", touch);
      vp.removeEventListener("touchmove", touch);
      vp.removeEventListener("touchend", lift);
      vp.removeEventListener("touchcancel", lift);
      vp.removeEventListener("pointerover", hover);
      vp.removeEventListener("pointerdown", down);
      vp.removeEventListener("click", click, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [viewportRef, zoomBy, movable]);

  return useMemo(() => ({ apply, zoomBy, toStart }), [apply, zoomBy, toStart]);
}
