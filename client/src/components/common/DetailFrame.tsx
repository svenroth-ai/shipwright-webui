/*
 * DetailFrame — the frame around one entry's details (FR-01.38): the side panel
 * when the page offers one (desktop, tablet held sideways), else the shell's
 * bottom sheet. Escape closes it and focus goes back to the row it came from
 * (`returnFocus` is that row's title). Shared by the Inbox and Triage (rows carry
 * `.inbox-row-title`). Styles: styles/inbox-detail.css.
 */
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useDetailHost } from "./detailSelection";
import { Sheet } from "./Sheet";

interface Props {
  leadwright?: boolean;
  /** The kind of entry, shown as the frame's heading. */
  heading: string;
  /** The entry's own title, the accessible name of the panel. */
  name: string;
  onClose: () => void;
  /** Test id of the row title that gets focus back. */
  returnFocus: string;
  /** Selector of the rows it belongs to, where a test id alone is not unique. */
  returnWithin?: string;
  testId: string;
  describedBy?: string;
  children: ReactNode;
}

const byTestId = (testId: string, within = "") =>
  document.querySelector<HTMLElement>(`${within} [data-testid="${CSS.escape(testId)}"]`.trim());

function focusRow(testId: string, within?: string): void {
  byTestId(testId, within)?.focus();
}

/** The row titles in list order, taken when the details open. */
function rowOrder(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".inbox-row-title"), (el) => el.dataset.testid ?? "");
}

/**
 * The entry left the list (decided in its details): focus goes to the row that
 * came after it, else the one before, and the list stays where it was.
 */
function focusSurvivor(returnFocus: string, order: readonly string[], within?: string): void {
  setTimeout(() => {
    const find = (id: string) => byTestId(id);
    if (byTestId(returnFocus, within)) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const at = order.indexOf(returnFocus);
    const next = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()].map(find).find(Boolean);
    (next ?? document.querySelector<HTMLElement>(".inbox-row-title"))?.focus({ preventScroll: true });
  }, 0);
}

export function DetailFrame({ heading, name, onClose, returnFocus, returnWithin, testId, describedBy, children, leadwright }: Props) {
  const host = useDetailHost();
  const panel = host?.panel ?? null;
  const body = useRef<HTMLDivElement>(null);
  // The listener below outlives renders: it must call the current onClose.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  const register = host?.register;
  useEffect(() => register?.(), [register]);
  useEffect(() => {
    const order = rowOrder();
    return () => focusSurvivor(returnFocus, order, returnWithin);
  }, [returnFocus, returnWithin]);

  useEffect(() => {
    if (!panel) return;
    body.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // A popover or dialog on top handles its own Escape and marks the event.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close.current();
      focusRow(returnFocus, returnWithin);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, returnFocus, returnWithin]);

  if (panel) {
    return createPortal(
      // A portal bubbles React events up to the row that rendered it.
      <div
        ref={body}
        role="dialog"
        aria-label={name}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={leadwright ? "detail-frame detail-frame--panel lw-form-surface" : "detail-frame detail-frame--panel"}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="detail-head">
          <h2 className="detail-heading">{heading}</h2>
          <button
            type="button"
            className="detail-close"
            aria-label="Close"
            onClick={() => {
              onClose();
              focusRow(returnFocus, returnWithin);
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>,
      panel,
    );
  }

  return (
    <Sheet contentClassName={leadwright ? "lw-form-surface" : undefined}
      open
      onOpenChange={(open) => {
        if (open) return;
        onClose();
        // The row may have been rebuilt since the sheet opened.
        setTimeout(() => focusRow(returnFocus, returnWithin), 0);
      }}
      title={heading}
      initialDetent="full"
      // A tablet held upright: the sheet component would make a side panel there.
      bottom
    >
      <div className="detail-frame detail-frame--sheet" data-testid={testId} aria-describedby={describedBy} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </Sheet>
  );
}
