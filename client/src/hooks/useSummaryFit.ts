/*
 * Whether the Triage severity key fits on the pill line, and whether the pills
 * run past the row's end (a fade says there is more). Measured, because both
 * depend on the counts and the width; without a layout (jsdom) the key fits.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export function useSummaryFit(onLegendFit?: (fits: boolean) => void) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [legendFits, setFits] = useState(true);
  const [fade, setFade] = useState(false);
  const keyWidth = useRef(0);
  const report = useRef(onLegendFit);
  useEffect(() => {
    report.current = onLegendFit;
  });

  const measure = useCallback(() => {
    const pills = node?.querySelector<HTMLElement>(".triage-pills");
    if (!node || !pills || node.clientWidth === 0) return;
    const key = node.querySelector<HTMLElement>(".triage-summary-key");
    if (key) keyWidth.current = key.offsetWidth;
    const items = Array.from(pills.children) as HTMLElement[];
    const natural = items.reduce((sum, el) => sum + el.offsetWidth, 0) + 8 * Math.max(items.length - 1, 0);
    const fits = keyWidth.current === 0 || natural + 12 + keyWidth.current <= node.clientWidth;
    setFits(fits);
    report.current?.(fits);
    setFade(pills.scrollWidth - pills.clientWidth > 1 && pills.scrollLeft + pills.clientWidth < pills.scrollWidth - 2);
  }, [node]);

  // The inputs are what the row holds (counts, notices) and its width.
  useEffect(() => {
    if (!node) return;
    measure();
    const content = typeof MutationObserver === "undefined" ? null : new MutationObserver(measure);
    content?.observe(node, { childList: true, subtree: true, characterData: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    node.addEventListener("scroll", measure, true);
    return () => {
      content?.disconnect();
      observer?.disconnect();
      node.removeEventListener("scroll", measure, true);
    };
  }, [node, measure]);

  return { ref: setNode, legendFits, fade };
}
