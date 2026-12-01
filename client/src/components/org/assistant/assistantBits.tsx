/*
 * assistantBits — small pieces the assistant page's sections share
 * (assistant-sessions WU 14B).
 *
 * `LaterButton` places a control the approved mockup shows whose action
 * lands in a later unit (the Edit dialogs and the control Fix: WU 9B; Fold:
 * WU 10). It is rendered disabled and says so, so the layout is final now and
 * no click ever pretends to do something.
 */

import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

export const LATER_TITLE = "Not available yet: this arrives with a later update";

export function LaterButton({ label, ariaLabel, testId, icon = label === "Edit" }: { label: string; ariaLabel: string; testId: string; icon?: boolean }) {
  return (
    <button
      type="button"
      disabled
      aria-label={`${ariaLabel} (not available yet)`}
      title={LATER_TITLE}
      data-testid={testId}
      className="inline-flex items-center gap-1 rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 text-[12px] text-[var(--muted)] opacity-70 pointer-coarse:min-h-[44px]"
    >
      {icon && <Pencil size={11} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

/** A `.sheet` with the Ship's Log heading row (`.sheet-h`) and a body. */
export function Sheet({ title, caption, testId, children }: { title: string; caption?: ReactNode; testId: string; children: ReactNode }) {
  return (
    <section className="sheet" data-testid={testId} aria-label={title}>
      <div className="sheet-h">
        <h2 className="heading m-0">{title}</h2>
        {caption !== undefined && <span className="caption">{caption}</span>}
      </div>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

/** One quiet line inside a sheet body. */
export function SheetNote({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <p className="m-0 px-4 py-3 text-[13px] text-[var(--muted)]" data-testid={testId}>
      {children}
    </p>
  );
}
