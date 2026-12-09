/* Class strings of the Triage action forms (styles/triage-forms.css holds the layout). */
export const DLG_BOX =
  "fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[540px] max-w-[min(90vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card)] bg-[var(--surface-form,#edeae7)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))] kbd-dialog";

export const DLG_FIELD =
  "h-9 w-full rounded-[var(--radius-button)] border-[1.5px] border-[var(--surface-form-line,#8e847e)] bg-white px-2.5 text-sm font-normal text-[var(--color-text)] pointer-coarse:h-11 pointer-coarse:text-base";

const BUTTON =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-[var(--radius-button)] px-5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-11";

export const DLG_PRIMARY = `${BUTTON} bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)]`;
export const DLG_SECONDARY = `${BUTTON} border-[1.5px] border-[var(--surface-form-line,#8e847e)] bg-white text-[var(--color-text)] hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)]`;
