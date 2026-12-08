/*
 * TriageDismissDialog — the optional-reason form behind Dismiss and Resolve on a
 * phone or tablet (FR-01.38): a sheet on a phone, a dialog on a tablet. Nothing
 * is sent until its button is pressed.
 */
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";

import { useTriageWritePending } from "../../hooks/useSnoozePending";
import { useDismissTriageItem, useTriageDrift } from "../../hooks/useTriage";
import { FormDialog } from "../common/FormDialog";
import type { TriageActionRequest } from "./triageActionContext";
import { DLG_BOX, DLG_FIELD, DLG_PRIMARY, DLG_SECONDARY } from "./triageDialogStyles";

export function TriageDismissDialog({ request, onClose }: { request: TriageActionRequest; onClose: () => void }) {
  const { projectId, item } = request;
  const label = request.kind === "resolve" ? "Resolve" : "Dismiss";
  const dismiss = useDismissTriageItem(projectId);
  const drift = useTriageDrift(projectId);
  const pending = useTriageWritePending(projectId, item.id);
  const writeDisabled = drift.data?.write?.available === false;
  const [reason, setReason] = useState(request.reason ?? "");
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (pending || writeDisabled) return;
    setError(null);
    try {
      const result = await dismiss.mutateAsync({ triageId: item.id, reason: reason.trim() || null });
      if (!result.ok) {
        const body = result.body as { error?: string; message?: string };
        setError(body.message || `${label} failed (${result.status}): ${body.error}`);
        return;
      }
      request.onDone?.();
      onClose();
    } catch (err) {
      setError(`${label} failed — could not reach the server. ${String(err).slice(0, 120)}`);
    }
  };

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} testId="triage-dismiss-dialog" title={`${label} this item`} subtitle={item.title} className={DLG_BOX} fit>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="triage-dlg-fields">
          <label className="triage-dlg-label">
            {label} — reason (optional)
            <input type="text" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="out of scope this sprint" className={DLG_FIELD} data-testid="triage-dismiss-dialog-reason" />
          </label>
          {writeDisabled && <p className="triage-dlg-warn">{label} is unavailable: {drift.data?.write?.reason ?? "Triage writing is unavailable."}</p>}
          {error && <p className="triage-dlg-error" role="alert" data-testid="triage-dismiss-dialog-error">{error}</p>}
        </div>
        <div className="triage-dlg-foot">
          <Dialog.Close asChild>
            <button type="button" className={DLG_SECONDARY}>Cancel</button>
          </Dialog.Close>
          <button type="submit" className={DLG_PRIMARY} disabled={pending || writeDisabled} data-testid="triage-dismiss-dialog-confirm">
            {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {label}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
