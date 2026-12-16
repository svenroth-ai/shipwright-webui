/*
 * Which element gets a hover / focus tooltip, and what it says (design-check A5).
 *
 * One rule for every icon-only control: the tooltip text is the accessible name
 * (`aria-label`), or `data-tooltip` where the control must say more (an active
 * filter names its value: "Task state: Paused"). A control with visible text
 * needs none, and `data-no-tooltip` opts out. Pure functions: the layer
 * (`components/common/IconTooltip.tsx`) only listens and paints.
 */

const TARGET = 'button, [role="button"], a[href]';
const OPT_OUT = "[data-no-tooltip], .xterm";

export interface TooltipTarget {
  el: HTMLElement;
  text: string;
}

/** Text the control shows on screen, leaving out screen-reader-only and hidden parts. */
function visibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  if (node.classList.contains("sr-only") || node.getAttribute("aria-hidden") === "true") return "";
  // A label a stylesheet hides at a narrow width (`.fit-label`, `hidden lg:inline`) leaves an icon-only control.
  if (getComputedStyle(node).display === "none") return "";
  return Array.from(node.childNodes).map(visibleText).join("");
}

export function tooltipTextOf(el: HTMLElement): string | null {
  const explicit = el.getAttribute("data-tooltip")?.trim();
  if (explicit) return explicit;
  const name = el.getAttribute("aria-label")?.trim();
  if (!name) return null;
  return visibleText(el).trim() === "" ? name : null;
}

export function resolveTooltipTarget(node: EventTarget | null): TooltipTarget | null {
  if (!(node instanceof Element)) return null;
  const el = node.closest<HTMLElement>(TARGET);
  if (!el || el.closest(OPT_OUT)) return null;
  const text = tooltipTextOf(el);
  if (!text) return null;
  return { el, text };
}

export interface Placement {
  left: number;
  top: number;
  below: boolean;
}

/** Below the control, centred, kept 8 px inside the viewport; above when there is no room below. */
export function placeTooltip(anchor: DOMRect, size: { width: number; height: number }, viewport: { width: number; height: number }): Placement {
  const gap = 8;
  const margin = 8;
  const left = Math.min(Math.max(margin, anchor.left + anchor.width / 2 - size.width / 2), Math.max(margin, viewport.width - size.width - margin));
  const fitsBelow = anchor.bottom + gap + size.height <= viewport.height - margin;
  return { left, top: fitsBelow ? anchor.bottom + gap : Math.max(margin, anchor.top - gap - size.height), below: fitsBelow };
}
