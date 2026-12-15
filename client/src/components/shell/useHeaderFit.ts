/*
 * Header fit (FR-01.38): title bar controls never overlap. The bar tries these
 * levels in order and stops at the first one that fits (styles/shell.css):
 *
 *   0  everything with labels
 *   1  the primary create button drops its label (the name stays for readers)
 *   2  the Board / List toggle shows icons only
 *   3  the project picker narrows and truncates
 *   4  the tool group moves to a second row (always so on a phone)
 *
 * Every measurement restarts at level 0. Refit when width or content changes,
 * not when the chosen fit itself changes the height of the header.
 */
import { useLayoutEffect, type RefObject } from "react";

export const TWO_ROW_LEVEL = 4;

export function pickFitLevel(overflows: (level: number) => boolean): number {
  let level = 0;
  while (level < TWO_ROW_LEVEL && overflows(level)) level += 1;
  return level;
}

/** The row is too narrow: it scrolls, or its end cluster has slid into the right
 *  padding, which `scrollWidth` does not count. */
export function rowOverflows(inner: HTMLElement): boolean {
  if (inner.scrollWidth > inner.clientWidth + 1) return true;
  const end = inner.lastElementChild;
  if (!end) return false;
  const limit = inner.getBoundingClientRect().right - (parseFloat(getComputedStyle(inner).paddingRight) || 0);
  // a negative margin lets the cluster reach into the padding on purpose
  const bleed = Math.min(0, parseFloat(getComputedStyle(end).marginRight) || 0);
  return end.getBoundingClientRect().right + bleed > limit + 1;
}

export function useHeaderFit(ref: RefObject<HTMLElement | null>, compact: boolean, searchOpen: boolean, singleRow = false): void {
  useLayoutEffect(() => {
    const header = ref.current;
    const inner = header?.querySelector<HTMLElement>(".inner");
    if (!header || !inner) return;

    if (singleRow) {
      delete header.dataset.fit;
      return;
    }

    const fit = () => {
      if (compact) {
        header.dataset.fit = String(TWO_ROW_LEVEL);
        return;
      }
      header.dataset.fit = String(
        pickFitLevel((level) => {
          header.dataset.fit = String(level);
          return rowOverflows(inner);
        }),
      );
    };

    fit();
    // A phone has one fixed layout: nothing to watch.
    if (compact) return;
    // Wrapping changes height. Feeding that change back into fit can alternate
    // between wrapped and unwrapped layouts even when available width is fixed.
    let observedWidth: number | undefined;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === observedWidth) return;
      observedWidth = entry.contentRect.width;
      fit();
    });
    resize?.observe(header);
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(fit);
    mutation?.observe(inner, { childList: true, subtree: true, characterData: true });
    // A web font swapping in widens text without any DOM change.
    const fonts = document.fonts;
    let live = true;
    void fonts?.ready.then(() => live && fit());
    fonts?.addEventListener?.("loadingdone", fit);
    return () => {
      live = false;
      fonts?.removeEventListener?.("loadingdone", fit);
      resize?.disconnect();
      mutation?.disconnect();
    };
  }, [ref, compact, searchOpen, singleRow]);
}
