import { useState } from "react";
import { useOrgOnboardingStatus } from "../../hooks/useOrgOnboardingStatus";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchObservationScope, postObservationScope, type ObservationSources } from "../../lib/assistantWizardApi";
import { completeObservationChoice, NO_OBSERVATION, ObservationSourceFields } from "./ObservationSourceFields";
import { Sheet } from "./assistant/assistantBits";

export function AssistantObservationScope({ id, stage, initialOpen = false }: { id: string; stage: string; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const current = useQuery({ queryKey: ["org-observation-scope", id], queryFn: () => fetchObservationScope(id), enabled: open, retry: false });
  return (
    <Sheet title="Observation access" testId="assistant-observation-access">
      <div className={open ? "org-form lw-form-surface lw-task-form rounded-lg p-3" : "org-form"}>
      {!open && <div className="org-actions"><button type="button" className="btn-outline btn-row-level" onClick={() => setOpen(true)}>Manage observation access</button></div>}
      {open && current.isPending && <p role="status">Reading the assistant's access…</p>}
      {open && current.isError && <div className="org-actions"><p role="alert">Access could not be read.</p><button type="button" className="btn-outline btn-row-level" onClick={() => void current.refetch()}>Check again</button></div>}
      {open && current.data?.editable === false && <p>Restore this archived assistant before changing its observation access.</p>}
      {open && !current.isError && current.data?.editable &&
        <ScopeForm key={current.data.rev} id={id} stage={stage} rev={current.data.rev} current={current.data.sources} refresh={() => void current.refetch()} close={() => setOpen(false)} />}
      {open && !current.data?.editable && <div className="org-actions"><button type="button" className="btn-outline btn-row-level" onClick={() => setOpen(false)}>Close</button></div>}
      </div>
    </Sheet>
  );
}

function ScopeForm({ id, stage, rev, current, refresh, close }: {
  id: string; stage: string; rev: number; current: ObservationSources | null; refresh: () => void; close: () => void;
}) {
  const [draft, setDraft] = useState<ObservationSources | null>(current);
  const setup = useOrgOnboardingStatus();
  const [historyPending, setHistoryPending] = useState(false);
  const save = useMutation({ mutationFn: (value: ObservationSources) => postObservationScope(id, rev, value), onSuccess: () => { refresh(); close(); } });
  return <>
    {draft === null
      ? <p>{stage === "acts" ? "This assistant has no explicit observation access." : "This assistant uses its existing observation settings."} Choose access to set it explicitly.</p>
      : <ObservationSourceFields value={draft} set={setDraft} assistant={id} onHistoryPending={setHistoryPending} historyReady={setup.data?.historyReady === true && !setup.isError} />}
    {historyPending && <p role="status">Apply the selected observation start or keep the current start before saving.</p>}
    {save.isError && <div className="org-actions"><p role="alert">Access could not be confirmed.</p><button type="button" className="btn-outline btn-row-level"
      onClick={() => { save.reset(); refresh(); }}>Reload saved access</button></div>}
    <div className="org-actions">
      <button type="button" className="btn-outline btn-row-level" disabled={save.isPending} onClick={close}>Cancel</button>
      {draft === null
        ? <button type="button" className="btn-primary" onClick={() => setDraft(NO_OBSERVATION)}>Choose new access</button>
        : <button type="button" className="btn-primary" disabled={historyPending || !completeObservationChoice(draft) || save.isPending || save.isError}
          onClick={() => save.mutate(draft)}>Save observation access</button>}
    </div>
  </>;
}
