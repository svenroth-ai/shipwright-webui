import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchObservationScope, postObservationScope, type ObservationSources } from "../../lib/assistantWizardApi";
import { completeObservationChoice, NO_OBSERVATION, ObservationSourceFields } from "./ObservationSourceFields";

export function AssistantObservationScope({ id, stage }: { id: string; stage: string }) {
  const [open, setOpen] = useState(false);
  const current = useQuery({ queryKey: ["org-observation-scope", id], queryFn: () => fetchObservationScope(id), enabled: open, retry: false });
  return (
    <section className="org-card" aria-label="Observation access">
      {!open && <button type="button" className="btn-outline" onClick={() => setOpen(true)}>Manage observation access</button>}
      {open && current.isPending && <p role="status">Reading the assistant's access…</p>}
      {open && current.isError && <p role="alert">Access could not be read. <button type="button" className="aw-link" onClick={() => void current.refetch()}>Check again</button></p>}
      {open && current.data?.editable === false && <p>Restore this archived assistant before changing its observation access.</p>}
      {open && !current.isError && current.data?.editable &&
        <ScopeForm key={current.data.rev} id={id} stage={stage} rev={current.data.rev} current={current.data.sources} refresh={() => void current.refetch()} close={() => setOpen(false)} />}
      {open && !current.data?.editable && <button type="button" className="aw-link" onClick={() => setOpen(false)}>Close</button>}
    </section>
  );
}

function ScopeForm({ id, stage, rev, current, refresh, close }: {
  id: string; stage: string; rev: number; current: ObservationSources | null; refresh: () => void; close: () => void;
}) {
  const [draft, setDraft] = useState<ObservationSources | null>(current);
  const save = useMutation({ mutationFn: (value: ObservationSources) => postObservationScope(id, rev, value), onSuccess: () => { refresh(); close(); } });
  return <>
    {draft === null ? <div>
      <p>{stage === "acts" ? "This assistant has no explicit observation access." : "This assistant uses its existing observation settings."} Choose access to set it explicitly.</p>
      <button type="button" className="btn-outline" onClick={() => setDraft(NO_OBSERVATION)}>Choose new access</button>
    </div> : <>
      <ObservationSourceFields value={draft} set={setDraft} />
      <button type="button" className="btn-primary" disabled={!completeObservationChoice(draft) || save.isPending || save.isError}
        onClick={() => save.mutate(draft)}>Save observation access</button>
    </>}
    {save.isError && <p role="alert">Access could not be confirmed. <button type="button" className="aw-link"
      onClick={() => { save.reset(); refresh(); }}>Reload saved access</button></p>}
    <button type="button" className="aw-link" disabled={save.isPending} onClick={close}>Cancel</button>
  </>;
}
