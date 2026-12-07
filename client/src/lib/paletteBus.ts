/** Open the command palette from a clickable control (the phone has no chord). */
export const OPEN_PALETTE_EVENT = "shipwright:open-command-palette";

export function openCommandPalette(): void {
  window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT));
}
