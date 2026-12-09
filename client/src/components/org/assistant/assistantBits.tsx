/*
 * assistantBits — small pieces the assistant page's sections share
 * (assistant-sessions WU 14B).
 *
 * `EditButton` opens one Edit dialog (WU 9B, AS-14); it replaced 14B's
 * disabled placeholder, which a keyboard could not reach.
 * `Sheet` is the Org panel (org-panels.css): a dark panel with its heading and
 * one light card of hairline rows. `bare` leaves out the card, for content that
 * brings its own cards (the Inbox rows); `rows` names another hairline-row
 * class (the Settings page's).
 */

import type { ReactNode } from "react";
import { Pencil } from "lucide-react";

export function EditButton({ ariaLabel, testId, onClick }: { ariaLabel: string; testId: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={ariaLabel} data-testid={testId} onClick={onClick} className="ax-btn2">
      <Pencil size={14} aria-hidden="true" />
      <span>Edit</span>
    </button>
  );
}

export function Sheet({ title, caption, testId, bare = false, rows = "org-rows", children }: { title: string; caption?: ReactNode; testId: string; bare?: boolean; rows?: "org-rows" | "settings-rows"; children: ReactNode }) {
  return (
    <section className="org-panel" data-testid={testId} aria-label={title}>
      <div className="org-panel-h">
        <h2>{title}</h2>
        {caption !== undefined && <span className="org-panel-sub">{caption}</span>}
      </div>
      {bare ? children : <div className={`org-card ${rows}`}>{children}</div>}
    </section>
  );
}

/** One quiet line inside a panel's card. */
export function SheetNote({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <p className="org-row org-muted m-0" data-testid={testId}>
      {children}
    </p>
  );
}
