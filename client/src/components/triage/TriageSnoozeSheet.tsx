/*
 * TriageSnoozeSheet — Snooze on a phone or tablet (FR-01.38): the presets as an
 * action list (bottom sheet on a phone, popover at the button on a tablet), and
 * "Pick a date…" as a small form. Nothing is sent until a choice is tapped.
 */
import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Calendar, Clock } from "lucide-react";

import { useTriageWritePending } from "../../hooks/useSnoozePending";
import { useSnoozeTriageItem, useTriageDrift } from "../../hooks/useTriage";
import { useWidthClass } from "../../hooks/useWidthClass";
import { minRevisitDate, snoozePresets } from "../../lib/triageSnooze";
import { FormDialog } from "../common/FormDialog";
import { Sheet } from "../common/Sheet";
import type { TriageActionRequest } from "./triageActionContext";
import { DLG_BOX, DLG_FIELD, DLG_PRIMARY, DLG_SECONDARY } from "./triageDialogStyles";

export function TriageSnoozeSheet({ request, onClose }: { request: TriageActionRequest; onClose: () => void }) {
  const { projectId, item } = request;
  const snooze = useSnoozeTriageItem(projectId);
  const drift = useTriageDrift(projectId);
  const pending = useTriageWritePending(projectId, item.id);
  const phone = useWidthClass() === "compact";
  const writeDisabled = drift.data?.write?.available === false;
  const blocked = pending || writeDisabled;
  const [picking, setPicking] = useState(false);
  const min = minRevisitDate();
  const [date, setDate] = useState(min);
  const [error, setError] = useState<string | null>(null);
  const anchor = useRef<HTMLElement | null>(request.anchor ?? null);
  const presets = snoozePresets();

  const send = async (revisitAt: string | undefined) => {
    if (blocked) return;
    setError(null);
    try {
      const result = await snooze.mutateAsync({ triageId: item.id, reason: request.reason?.trim() || null, revisitAt });
      if (!result.ok) {
        const body = result.body as { error?: string; message?: string };
        setError(body.message || `Snooze failed (${result.status}): ${body.error}`);
        return;
      }
      request.onDone?.();
      onClose();
    } catch (err) {
      setError(`Snooze failed — could not reach the server. ${String(err).slice(0, 120)}`);
    }
  };

  const notes = (
    <>
      {writeDisabled && <p className="triage-dlg-warn">Snooze is unavailable: {drift.data?.write?.reason ?? "Triage writing is unavailable."}</p>}
      {error && <p className="triage-dlg-error" role="alert" data-testid="triage-snooze-error">{error}</p>}
    </>
  );

  if (picking) {
    return (
      <FormDialog open onOpenChange={(o) => !o && onClose()} testId="triage-snooze-date-dialog" title="Snooze until" subtitle="The finding returns to the open list on this day." className={DLG_BOX} fit>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (date && date >= min) void send(date);
          }}
        >
          <div className="triage-dlg-fields">
            <label className="triage-dlg-label">
              Pick a date
              <input type="date" min={min} value={date} onChange={(e) => setDate(e.target.value)} className={DLG_FIELD} data-testid="triage-snooze-date" />
            </label>
            {notes}
          </div>
          <div className="triage-dlg-foot">
            <Dialog.Close asChild>
              <button type="button" className={DLG_SECONDARY}>Cancel</button>
            </Dialog.Close>
            <button type="submit" className={DLG_PRIMARY} disabled={blocked || !date || date < min} data-testid="triage-snooze-date-go">
              Snooze until this date
            </button>
          </div>
        </form>
      </FormDialog>
    );
  }

  const preset = (label: string, value: string | undefined, testId: string) => (
    <button type="button" className="sw-action" disabled={blocked} onClick={() => void send(value)} data-testid={testId}>
      <span className="sw-action-icon" aria-hidden="true"><Clock size={18} /></span>
      <span className="sw-action-label">{value ? `${label} (${value})` : label}</span>
    </button>
  );

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Snooze" hideTitle={!phone} anchorRef={phone || !anchor.current ? undefined : anchor} testId="triage-snooze-sheet">
      <div className="sw-actions row-menu">
        <div className="sw-action-heading">Snooze until</div>
        {preset("Tomorrow", presets.tomorrow, "triage-snooze-tomorrow")}
        {preset("In 1 week", presets.week, "triage-snooze-week")}
        {preset("In 1 month", presets.month, "triage-snooze-month")}
        {preset("No date", undefined, "triage-snooze-nodate")}
        <div className="sw-action-rule" />
        <button type="button" className="sw-action" disabled={blocked} onClick={() => setPicking(true)} data-testid="triage-snooze-pick">
          <span className="sw-action-icon" aria-hidden="true"><Calendar size={18} /></span>
          <span className="sw-action-label">Pick a date…</span>
        </button>
        {notes}
      </div>
      {phone && (
        <div className="sw-sheet-cancel">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
        </div>
      )}
    </Sheet>
  );
}
