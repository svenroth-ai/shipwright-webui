/*
 * One boxed look for every icon-only tool in a title bar (board, Triage, Projects):
 * 36 px square on a pointer, 44 px on touch, the same 1.5 px border (design-check A7).
 * Shared so the board filters, density, Plain Claude and the Triage menus cannot drift apart.
 */
export const TOOLBAR_ICON_BUTTON =
  "relative inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-button)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] border-[1.5px] border-[var(--color-border)] text-[var(--color-muted)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-text)] data-[active]:border-[var(--color-primary)] data-[active]:text-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-60";
