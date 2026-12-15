/*
 * The one landmark every dropdown menu is portalled into (FR-01.38, axe `region`).
 *
 * A Radix menu is portalled to the end of <body>, outside every landmark, so axe reports its items as content
 * outside a landmark (`region`, moderate). The layer is a labelled region of its own: the menu's content sits in a
 * landmark, and an empty layer is `display: none` (styles/sheet.css), so a closed menu adds nothing for a screen reader.
 *
 * `aria-live="off"` is deliberate: Radix's dialog hides every other body child with aria-hidden while it is open,
 * except live regions (aria-hidden's own rule). Without it a menu opened INSIDE a dialog (the phase picker of
 * New task) would land in a hidden subtree.
 */
export const MENU_LAYER_ID = "menu-layer";

export function menuLayer(): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  let el = document.getElementById(MENU_LAYER_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = MENU_LAYER_ID;
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", "Open menu");
    el.setAttribute("aria-live", "off");
    document.body.appendChild(el);
  }
  return el;
}

/**
 * True while a dropdown menu is open. A menu is non-modal (the page stays reachable), so anything that moves focus on
 * its own (the terminal's first-connect focus) would close it: those callers ask first and leave focus where it is.
 */
export function menuIsOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector(`#${MENU_LAYER_ID} [role="menu"]`) !== null;
}
