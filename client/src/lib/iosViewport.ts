/*
 * iOS focus zoom (FR-01.86): Safari zooms the page when a focused field has a font below 16px. The chat's
 * message field is painted at the mouse size (14px) on a tablet, so on an iPad ONLY (Apple touch device AND
 * the tablet rule's scope) the viewport meta carries `maximum-scale=1` while that field has the focus, and
 * gets its exact former content back afterwards. Other platforms honour the limit and would lose zoom.
 */
import { useEffect, useRef } from "react";

import { isAppleTouchDevice } from "./installApp";
import { TABLET_SCOPE } from "./tabletScope";

type Device = Parameters<typeof isAppleTouchDevice>[0];

/** The content with the zoom limit; every other directive is kept. */
export function withMaximumScaleOne(content: string): string {
  const kept = content.split(",").map((part) => part.trim()).filter((part) => part && !part.startsWith("maximum-scale"));
  return [...kept, "maximum-scale=1"].join(", ");
}

/* One limit per meta element however many fields ask: the first keeps the original, the last puts it back. */
const holds = new WeakMap<Element, { original: string; count: number }>();

export function holdIosZoom(doc: Document = document, device: Device = navigator): () => void {
  const applies = isAppleTouchDevice(device) && doc.documentElement.matches(TABLET_SCOPE);
  const meta = applies ? doc.querySelector('meta[name="viewport"]') : null;
  const content = meta?.getAttribute("content");
  if (!meta || !content) return () => undefined;
  let hold = holds.get(meta);
  if (!hold) {
    hold = { original: content, count: 0 };
    holds.set(meta, hold);
    meta.setAttribute("content", withMaximumScaleOne(content));
  }
  hold.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hold.count -= 1;
    if (hold.count > 0) return;
    meta.setAttribute("content", hold.original);
    holds.delete(meta);
  };
}

/** The <html> attributes TABLET_SCOPE reads. */
const SCOPE_ATTRIBUTES = ["data-input", "data-width", "data-screen"];

/**
 * Holds the limit while the tablet scope applies, and follows the scope until disposed: a window made narrow
 * with the field still focused (split view) releases the limit, one made wide again applies it.
 */
function holdWhileInScope(): () => void {
  const root = document.documentElement;
  let release: (() => void) | null = null;
  const reconcile = () => {
    if (root.matches(TABLET_SCOPE)) release ??= holdIosZoom();
    else { release?.(); release = null; }
  };
  const observer = new MutationObserver(reconcile);
  observer.observe(root, { attributes: true, attributeFilter: SCOPE_ATTRIBUTES });
  reconcile();
  return () => { observer.disconnect(); release?.(); release = null; };
}

/** Focus and blur handlers of a field below 16px; unmounting while focused releases too. */
export function useIosFocusZoomGuard(): { onFocus: () => void; onBlur: () => void } {
  const dispose = useRef<(() => void) | null>(null);
  const handlers = useRef({
    onFocus: () => { dispose.current ??= holdWhileInScope(); },
    onBlur: () => { dispose.current?.(); dispose.current = null; },
  });
  useEffect(() => handlers.current.onBlur, []);
  return handlers.current;
}
