/*
 * TriageActionDialogs — shows the one action form the page was asked for
 * (triageActionContext). Everything is bound to the entry's own project.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useTriageDisplayItem, useTriageDrift } from "../../hooks/useTriage";
import { FormDialog } from "../common/FormDialog";
import { PromoteModal } from "./PromoteModal";
import { TriageActionContext, type TriageActionRequest } from "./triageActionContext";
import { DLG_BOX } from "./triageDialogStyles";
import { TriageDismissDialog } from "./TriageDismissDialog";
import { QuickEditForm } from "./TriageQuickEdit";
import { focusBackToRow, rowOrder, type RowRef } from "./triageRowFocus";
import { TriageSnoozeSheet } from "./TriageSnoozeSheet";

function Promote({ request, onClose }: { request: TriageActionRequest; onClose: () => void }) {
  const drift = useTriageDrift(request.projectId);
  return (
    <PromoteModal
      open
      onOpenChange={(o) => !o && onClose()}
      projectId={request.projectId}
      item={request.item}
      writeDisabled={drift.data?.write?.available === false}
      writeDisabledReason={drift.data?.write?.reason ?? "Triage writing is unavailable."}
      onPromoted={() => request.onDone?.()}
    />
  );
}

function Edit({ request, onClose }: { request: TriageActionRequest; onClose: () => void }) {
  const item = useTriageDisplayItem(request.projectId, request.item);
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} testId="triage-edit-dialog" title="Edit title and severity" subtitle={request.item.id} className={DLG_BOX}>
      <QuickEditForm projectId={request.projectId} item={item} onDone={onClose} dialog />
    </FormDialog>
  );
}

export function TriageActionDialogs({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ request: TriageActionRequest; n: number } | null>(null);
  const last = useRef<{ row: RowRef; order: RowRef[] } | null>(null);
  const open = useCallback((request: TriageActionRequest) => {
    last.current = { row: { projectId: request.projectId, id: request.item.id }, order: rowOrder() };
    setState((s) => ({ request, n: (s?.n ?? 0) + 1 }));
  }, []);
  const request = state?.request;
  const n = state?.n;
  // Bound to its own form: a late answer never closes a newer one.
  const close = useCallback(() => setState((s) => (s?.n === n ? null : s)), [n]);
  useEffect(() => {
    if (state || !last.current) return;
    const { row, order } = last.current;
    last.current = null;
    return focusBackToRow(row, order);
  }, [state]);
  const props = request ? { request, onClose: close } : null;

  return (
    <TriageActionContext.Provider value={open}>
      {children}
      {props && (
        <div key={state!.n} className="contents">
          {(props.request.kind === "dismiss" || props.request.kind === "resolve") && <TriageDismissDialog {...props} />}
          {props.request.kind === "snooze" && <TriageSnoozeSheet {...props} />}
          {props.request.kind === "promote" && <Promote {...props} />}
          {props.request.kind === "edit" && <Edit {...props} />}
        </div>
      )}
    </TriageActionContext.Provider>
  );
}
