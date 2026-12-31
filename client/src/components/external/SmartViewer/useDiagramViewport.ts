/*
 * Zoom, drag and start position of a drawn diagram inside its scroll box. Zooming only sets a CSS transform
 * on the drawn SVG (and the size of the box around it, so the scrollbars stay true); mermaid is never asked
 * again. Moving is scrolling: the mouse drags, a finger pans natively, two fingers pinch.
 */
import { useCallback, useEffect, useRef, type RefObject } from "react";

const MAX_SCALE = 4;
const MIN_SCALE = 0.1;
const START_MARGIN = 24;
export const ZOOM_STEP = 1.25;

function naturalSize(content: HTMLElement): { w: number; h: number } | null {
  const svg = content.querySelector("svg");
  if (!svg) return null;
  const box = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const w = parseFloat(svg.getAttribute("width") ?? "") || box[2];
  const h = parseFloat(svg.getAttribute("height") ?? "") || box[3];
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

  const apply = useCallback(
    (next: number) => {
      const sizer = sizerRef.current;
      const content = contentRef.current;
      if (!sizer || !content) return;
      const size = naturalSize(content);
      scale.current = next;
      // At 100% nothing is set: the drawing lies in the page as mermaid made it.
      const zoomed = next !== 1 && size !== null;
      Object.assign(sizer.style, zoomed ? { width: `${size.w * next}px`, height: `${size.h * next}px`, overflow: "hidden" } : { width: "", height: "", overflow: "" });
      Object.assign(content.style, zoomed ? { width: `${size.w}px`, transformOrigin: "0 0", transform: `scale(${next})` } : { width: "", transformOrigin: "", transform: "" });
    },
    [sizerRef, contentRef],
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
      const box = vp.getBoundingClientRect();
      const at = node.getBoundingClientRect();
      const left = at.left - box.left;
      const top = at.top - box.top;
      if (left + at.width > vp.clientWidth) vp.scrollLeft = left - START_MARGIN;
      if (top + at.height > vp.clientHeight) vp.scrollTop = top - Math.max(START_MARGIN, (vp.clientHeight - at.height) / 2);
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
      // Not on a scrollbar; a finger or pen scrolls natively.
      if (e.pointerType !== "mouse" || e.button !== 0 || e.clientX - box.left >= vp.clientWidth || e.clientY - box.top >= vp.clientHeight) return;
      drag = { x: e.clientX, y: e.clientY, left: vp.scrollLeft, top: vp.scrollTop, moved: false };
      e.preventDefault(); // no text selection while moving
      vp.focus({ preventScroll: true });
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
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
    vp.addEventListener("pointerdown", down);
    vp.addEventListener("click", click, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      vp.removeEventListener("wheel", wheel);
      vp.removeEventListener("touchstart", touch);
      vp.removeEventListener("touchmove", touch);
      vp.removeEventListener("pointerdown", down);
      vp.removeEventListener("click", click, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [viewportRef, zoomBy]);

  return { apply, zoomBy, toStart };
}
