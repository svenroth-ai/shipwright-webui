/** The look of the header's Resume button, icon-only on a phone. */
export const RESUME_CLASS = (iconOnly: boolean): string =>
  iconOnly
    ? "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-button,8px)] bg-[var(--btn-primary-bg)] text-white shadow-sm transition enabled:hover:bg-[var(--btn-primary-bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed disabled:saturate-50"
    : "sw-btn inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-button,8px)] bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[12px] font-semibold text-white shadow-sm transition enabled:hover:bg-[var(--btn-primary-bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed disabled:saturate-50 md:min-h-0 md:gap-2 md:px-4 md:py-1.5 md:text-[13px]";
