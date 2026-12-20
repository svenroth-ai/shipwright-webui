import { useState } from "react";
import { useOrgChart } from "../../../hooks/useOrgChart";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { editErrorText, isConflict } from "../../../lib/assistantEditApi";
import type { OrgChartLeadView } from "../../../lib/orgApi";
import { WrappedSelect } from "../../common/WrappedSelect";
import { EditDialogFrame, SaveButtons, useSaveSettings } from "./AssistantEditDialog";

function possibleSuperiors(leads: Record<string, OrgChartLeadView>, assistant: string): string[] {
  const excluded = new Set([assistant]);
  const pending = [assistant];
  while (pending.length > 0) {
    const lead = leads[pending.pop()!];
    for (const child of lead?.manages ?? []) {
      if (excluded.has(child)) continue;
      excluded.add(child);
      pending.push(child);
    }
  }
  return Object.keys(leads).filter((id) => !excluded.has(id));
}

export function ReportingLineDialog({ view, onClose }: { view: AssistantPageView; onClose: () => void }) {
  const [initial] = useState(() => ({ parent: view.reportsTo?.id ?? "", rev: view.rev }));
  const [parent, setParent] = useState(initial.parent);
  const chart = useOrgChart();
  const save = useSaveSettings(view.id);
  const leads = chart.data?.leads ?? {};
  const candidates = possibleSuperiors(leads, view.id);
  const stale = initial.rev !== view.rev || isConflict(save.error);
  const changed = parent !== initial.parent;
  const valid = parent === "" || candidates.includes(parent);
  const sameName = (id: string) => candidates.some((other) => id !== other && leads[id]?.name === leads[other]?.name);
  const label = (id: string) => sameName(id) ? `${leads[id]?.name} (${id})` : leads[id]?.name ?? view.reportsTo?.name ?? id;
  return (
    <EditDialogFrame title="Change who it reports to" testId="assistant-edit-dialog-reporting" onClose={onClose} fit
      footer={<SaveButtons onCancel={onClose} pending={save.isPending} disabled={!changed || !valid || stale || chart.isPending || chart.isError}
        onSave={() => save.mutate({ group: "reporting", rev: initial.rev, change: { reportsTo: parent || null } }, { onSuccess: onClose })} />}>
      <label className="aw-label" htmlFor="assistant-reporting-parent">Reports to</label>
      <WrappedSelect id="assistant-reporting-parent" fill value={parent} selectedLabel={parent === "" ? "You" : label(parent)}
        className="sw-select org-control" onChange={(event) => setParent(event.target.value)}>
        <option value="">You</option>
        {parent !== "" && !candidates.includes(parent) && <option value={parent} disabled>{label(parent)}</option>}
        {candidates.map((id) => <option key={id} value={id}>{label(id)}</option>)}
      </WrappedSelect>
      <p className="aw-muted">After a move, you approve its outputs. Any trust and open recommendations from the previous approver end. You can choose a new approver separately.</p>
      {chart.isError && <p role="alert">The organisation chart could not be read. Close this dialog and try again.</p>}
      {stale ? <p role="alert">This assistant changed. Close this dialog and reopen it to see the latest settings.</p> :
        save.isError && <p role="alert">{editErrorText(save.error)}</p>}
    </EditDialogFrame>
  );
}
