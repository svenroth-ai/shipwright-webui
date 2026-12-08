/*
 * DetailFrame — the frame around one entry's details (FR-01.38): the side panel
 * when the page offers one (desktop, tablet held sideways), else the shell's
 * bottom sheet. Escape closes it and focus goes back to the row it came from
 * (`returnFocus` is that row's title). Styles: styles/inbox-detail.css.
 */
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useWidthClass } from "../../hooks/useWidthClass";
import { useDetailHost } from "./detailSelection";
import { Sheet } from "./Sheet";

interface Props {
  /** The kind of entry, shown as the frame's heading. */
  heading: string;
  /** The entry's own title, the accessible name of the panel. */
  name: string;
  onClose: () => void;
  /** Test id of the row title that gets focus back. */
  returnFocus: string;
  testId: string;
  describedBy?: string;
  children: ReactNode;
}

function focusRow(testId: string): void {
  document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`)?.focus();
}

/** The entry left the list (decided in its details): keyboard focus goes to the first row left. */
function focusSurvivor(returnFocus: string): void {
  setTimeout(() => {
    if (document.querySelector(`[data-testid="${CSS.escape(returnFocus)}"]`)) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(".inbox-row-title")?.focus();
  }, 0);
}

export function DetailFrame({ heading, name, onClose, returnFocus, testId, describedBy, children }: Props) {
  const host = useDetailHost();
  const panel = host?.panel ?? null;
  const phone = useWidthClass() === "compact";
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => host?.register(), [host?.register]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => focusSurvivor(returnFocus), [returnFocus]);

  useEffect(() => {
    if (!panel) return;
    body.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // A popover or dialog on top handles its own Escape and marks the event.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
      focusRow(returnFocus);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, returnFocus]);

  if (panel) {
    return createPortal(
      // A portal bubbles React events up to the row that rendered it.
      <div
        ref={body}
        role="dialog"
        aria-label={name}
        aria-describedby={describedBy}
        tabIndex={-1}
        className="detail-frame detail-frame--panel"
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
              focusRow(returnFocus);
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
    <Sheet
      open
      onOpenChange={(open) => {
        if (open) return;
        onClose();
        // The row may have been rebuilt since the sheet opened.
        setTimeout(() => focusRow(returnFocus), 0);
      }}
      title={heading}
      initialDetent="full"
      // A tablet held upright: the sheet component would make a side panel there.
      pinned={!phone}
    >
      <div className="detail-frame detail-frame--sheet" data-testid={testId} aria-describedby={describedBy} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </Sheet>
  );
}
