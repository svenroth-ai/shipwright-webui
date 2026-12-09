/*
 * HeaderMenuSheet — the phone form of the task header menu (FR-01.38): the same
 * entries and test ids as the dropdown, in the shell's bottom sheet with the
 * action rows the task-card sheet uses.
 */
import { Fragment } from "react";

import { Sheet } from "../../common/Sheet";
import type { HeaderMenuEntry } from "./headerMenuModel";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: HeaderMenuEntry[];
  /** The task's title heads the sheet, as on the board's task sheet. */
  title?: string;
}

/** Long enough for the sheet to hand focus back before the action takes it. */
const AFTER_CLOSE_MS = 80;

export function HeaderMenuSheet({ open, onOpenChange, entries, title }: Props) {
  const select = (entry: HeaderMenuEntry) => {
    // A clipboard write needs the tap itself; without the async API the
    // textarea fallback needs the sheet's focus trap gone first.
    if (entry.copies && navigator.clipboard) {
      entry.run();
      onOpenChange(false);
      return;
    }
    onOpenChange(false);
    window.setTimeout(entry.run, AFTER_CLOSE_MS);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title || "Task actions"} testId="task-detail-menu" bottom fit>
      <div className="sw-actions">
        {entries.map((entry) => (
          <Fragment key={entry.id}>
          {entry.separatorBefore && <div className="sw-action-rule" role="separator" />}
          <button
            type="button"
            className={`sw-action${entry.danger ? " sw-action--danger" : ""}`}
            disabled={entry.disabled}
            onClick={() => select(entry)}
            data-testid={`task-detail-menu-${entry.id}`}
          >
            <span className="sw-action-icon" aria-hidden="true"><entry.icon size={20} /></span>
            <span className="sw-action-label">{entry.label}</span>
          </button>
          </Fragment>
        ))}
      </div>
      <div className="sw-sheet-cancel">
        <button type="button" className="btn-outline" onClick={() => onOpenChange(false)} data-testid="task-detail-menu-cancel">
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
