/*
 * RowMoreMenu — the three-dot button of a list row and the action list it opens
 * (FR-01.38): a bottom sheet on a phone, a popover at the button otherwise. The
 * same actions a row offers on hover (mouse) and behind a swipe (touch), so the
 * lists never say different things. Shared by the Inbox and Triage rows.
 */
import { MoreHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { useWidthClass } from "../../hooks/useWidthClass";
import { Sheet } from "./Sheet";

export interface RowAction {
  id: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Swipe panel colour. */
  tone?: "dark" | "warn" | "strong";
  /** Shorter label on the swipe button (the menu keeps `label`). */
  swipeLabel?: string;
  /** Red in the menu: the entry leaves the list. */
  danger?: boolean;
  /** It opens the entry's details: the menu then drops its general "Open details". */
  opensDetails?: boolean;
}

interface Props {
  /** Accessible name of the button, e.g. "Actions for <title>". */
  label: string;
  actions: readonly RowAction[];
  /** Test-id base: `<base>-more` and `<base>-menu-<action id>`. */
  testIdBase: string;
}

export function RowMoreMenu({ label, actions, testIdBase }: Props) {
  // The actions as they were when the menu opened: what the person saw is what runs.
  const [seen, setSeen] = useState<readonly RowAction[] | null>(null);
  const open = seen !== null;
  const setOpen = (next: boolean) => setSeen(next ? actions : null);
  const anchor = useRef<HTMLButtonElement>(null);
  const phone = useWidthClass() === "compact";

  // Close first, act on the next tick: an action may open its own dialog.
  const run = (action: RowAction) => () => {
    setOpen(false);
    setTimeout((seen?.find((a) => a.id === action.id) ?? action).onSelect, 0);
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="row-more"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-no-open
        data-testid={`${testIdBase}-more`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <MoreHorizontal size={20} aria-hidden="true" />
      </button>
      {open && (
        <Sheet
          open
          onOpenChange={setOpen}
          title="Actions"
          hideTitle={!phone}
          anchorRef={phone ? undefined : anchor}
          testId={`${testIdBase}-menu`}
        >
          {/* A portaled sheet bubbles React events up to the row: keep them here. */}
          <div className="sw-actions row-menu" onClick={(e) => e.stopPropagation()}>
            {actions.map((a) => (
              <button
                key={a.id}
                type="button"
                className={a.danger ? "sw-action sw-action--danger" : "sw-action"}
                disabled={a.disabled}
                onClick={run(a)}
                data-testid={`${testIdBase}-menu-${a.id}`}
              >
                <span className="sw-action-icon" aria-hidden="true">{a.icon}</span>
                <span className="sw-action-label">{a.label}</span>
              </button>
            ))}
          </div>
          {phone && (
            <div className="sw-sheet-cancel" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="btn-outline" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
