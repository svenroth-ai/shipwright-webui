/*
 * assistantBits — small pieces the assistant page's sections share
 * (assistant-sessions WU 14B).
 *
 * `EditButton` opens one Edit dialog (WU 9B, AS-14); it replaced 14B's
 * disabled placeholder, which a keyboard could not reach.
 */

import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

export function EditButton({ ariaLabel, testId, onClick }: { ariaLabel: string; testId: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      data-testid={testId}
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-[var(--radius-button,8px)] border border-[var(--line)] px-2 py-0.5 text-[12px] text-[var(--ink)] hover:bg-[var(--inset)] pointer-coarse:min-h-[44px]"
    >
      <Pencil size={11} aria-hidden="true" />
      <span>Edit</span>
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
