/*
 * TriageDetailActions — the sticky button bar of an entry's details (extracted
 * from TriageDetailModal to keep it under the 300-line cap). Edit · Fix now ·
 * Dismiss · Snooze ▾ · Promote; Fix now is the one accent button. A phone shows
 * "More" and "Fix now" (FR-01.38): More lists the rest, and each opens its form.
 */

import { useState } from "react";
import { ArrowUp, ChevronDown, Clock, Loader2, Pencil, RotateCcw, X } from "lucide-react";

import { useInputMode, useWidthClass } from "../../hooks/useWidthClass";
import { Sheet } from "../common/Sheet";
import { DLG_PRIMARY, DLG_SECONDARY } from "./triageDialogStyles";
import { TriageSnoozeMenu } from "./TriageSnoozeMenu";

interface Props {
  projectId: string;
  itemId: string;
  reason: string;
  /** A campaign CTA is shown above, so Fix now drops to the secondary style. */
  fixNowSecondary: boolean;
  fixNowLoading: boolean;
  dismissing: boolean;
  writeDisabled: boolean;
  writeDisabledReason: string;
  onFixNow: () => void;
  /** A Shipwright 2.0 row (`TriageItem.sw`). */
  sw?: "finding" | "notice";
  onDismiss: () => void;
  onPromote: () => void;
  onEdit: () => void;
  onSnoozed: () => void;
  /** A phone or touch tablet sends Dismiss and Snooze through their own forms. */
  onForm?: (kind: "dismiss" | "snooze", anchor?: HTMLElement) => void;
}

export function TriageDetailActions({
  projectId,
  itemId,
  reason,
  fixNowSecondary,
  fixNowLoading,
  dismissing,
  writeDisabled,
  writeDisabledReason,
  onFixNow,
  sw,
  onDismiss,
  onPromote,
  onEdit,
  onSnoozed,
  onForm,
}: Props) {
  const why = writeDisabled ? writeDisabledReason : undefined;
  const phone = useWidthClass() === "compact";
  const touch = useInputMode() === "touch";
  const [more, setMore] = useState(false);

  const fixNow = (
    <button
      type="button"
      onClick={onFixNow}
      disabled={fixNowLoading || sw !== undefined}
      className={fixNowSecondary ? DLG_SECONDARY : DLG_PRIMARY}
      data-testid="triage-fix-now"
    >
      {fixNowLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw size={16} aria-hidden="true" />}
      Fix now
    </button>
  );

  if (sw === "notice") return null;

  if (phone) {
    const entry = (label: string, icon: React.ReactNode, testId: string, disabled: boolean, run: () => void, danger?: boolean) => (
      <button
        type="button"
        className={danger ? "sw-action sw-action--danger" : "sw-action"}
        disabled={disabled}
        data-testid={testId}
        onClick={() => {
          setMore(false);
          run();
        }}
      >
        <span className="sw-action-icon" aria-hidden="true">{icon}</span>
        <span className="sw-action-label">{label}</span>
      </button>
    );
    return (
      <div className="detail-foot triage-foot flex-wrap">
        <button type="button" className={DLG_SECONDARY} aria-haspopup="dialog" onClick={() => setMore(true)} data-testid="triage-more">
          More <ChevronDown size={14} aria-hidden="true" />
        </button>
        {fixNow}
        {more && (
          <Sheet open onOpenChange={setMore} title="Actions" testId="triage-more-sheet">
            <div className="sw-actions row-menu">
              {entry("Promote", <ArrowUp size={18} />, "triage-promote", writeDisabled, onPromote)}
              {entry("Snooze…", <Clock size={18} />, "triage-snooze", writeDisabled || dismissing, () => onForm?.("snooze"))}
              {entry("Dismiss…", <X size={18} />, "triage-dismiss", writeDisabled || dismissing, () => onForm?.("dismiss"), true)}
              {entry("Edit", <Pencil size={18} />, "triage-edit-toggle", writeDisabled, onEdit)}
            </div>
            <div className="sw-sheet-cancel">
              <button type="button" className="btn-outline" onClick={() => setMore(false)}>Cancel</button>
            </div>
          </Sheet>
        )}
      </div>
    );
  }

  return (
    <div className="detail-foot triage-foot flex-wrap">
      <button
        type="button"
        onClick={onEdit}
        disabled={writeDisabled}
        title={why}
        className={`${DLG_SECONDARY} mr-auto`}
        data-testid="triage-edit-toggle"
      >
        <Pencil size={16} aria-hidden="true" />
        Edit
      </button>
      {fixNow}
      <button
        type="button"
        // One tap never dismisses: touch asks through the Dismiss form.
        onClick={(e) => (touch ? onForm?.("dismiss", e.currentTarget) : onDismiss())}
        disabled={writeDisabled || dismissing}
        aria-haspopup={touch ? "dialog" : undefined}
        title={why}
        className={DLG_SECONDARY}
        data-testid="triage-dismiss"
      >
        {dismissing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        Dismiss
      </button>
      {touch ? (
        // The shell sheet, as from the row; the popover is the mouse's.
        <button
          type="button"
          onClick={(e) => onForm?.("snooze", e.currentTarget)}
          disabled={writeDisabled || dismissing}
          title={why}
          aria-haspopup="dialog"
          className={DLG_SECONDARY}
          data-testid="triage-snooze"
        >
          Snooze <ChevronDown size={12} aria-hidden="true" />
        </button>
      ) : (
        <TriageSnoozeMenu
          projectId={projectId}
          itemId={itemId}
          reason={reason}
          disabled={writeDisabled || dismissing}
          disabledReason={writeDisabledReason}
          buttonClassName={DLG_SECONDARY}
          onSnoozed={onSnoozed}
        />
      )}
      <button
        type="button"
        onClick={onPromote}
        disabled={writeDisabled}
        title={why}
        className={DLG_SECONDARY}
        data-testid="triage-promote"
      >
        Promote
      </button>
    </div>
  );
}
