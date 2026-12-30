import { ApiError } from "../../lib/externalApi";
import { useState } from "react";
import { useOrgOnboardingStatus } from "../../hooks/useOrgOnboardingStatus";
import { useMutation, useQuery } from "@tanstack/react-query";
import { fetchObservationScope, postObservationScope, type ObservationSources } from "../../lib/assistantWizardApi";
import { completeObservationChoice, NO_OBSERVATION, ObservationSourceFields } from "./ObservationSourceFields";
import { CodexSessionRecovery } from "./CodexSessionRecovery";
import { ProfileRowContent, Sheet } from "./assistant/assistantBits";
import { MessagesSquare, RotateCcw } from "lucide-react";

export function AssistantObservationScope({ id, stage, initialOpen = false, embedded = false }: { id: string; stage: string; initialOpen?: boolean; embedded?: boolean }) {
  const [panel, setPanel] = useState<"access" | "recovery" | null>(initialOpen ? "access" : null);
  const open = panel !== null;
  const current = useQuery({ queryKey: ["org-observation-scope", id], queryFn: () => fetchObservationScope(id), enabled: open, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false });
  const contents = <div className={open ? "org-form lw-form-surface lw-task-form rounded-lg p-3" : "observation-scope-rows"}>
      {!open && <div className="grid">
        <button type="button" className="assistant-summary-row" aria-label="Manage observation access" onClick={() => setPanel("access")}><ProfileRowContent icon={MessagesSquare} title="Manage observation access" description="Sessions, projects and history" /></button>
        <button type="button" className="assistant-summary-row" onClick={() => setPanel("recovery")}><ProfileRowContent icon={RotateCcw} title="Recover a Codex session" /></button>
      </div>}
      {open && current.isPending && <p role="status">Reading the assistant's access…</p>}
      {open && current.isError && <div className="org-actions"><p role="alert">Access could not be read.</p><button type="button" className="btn-outline btn-row-level" onClick={() => void current.refetch()}>Check again</button></div>}
      {open && current.data?.editable === false && <p>Restore this archived assistant before changing its observation access.</p>}
      {panel === "recovery" && !current.isError && current.data?.editable && <CodexSessionRecovery id={id} sources={current.data.sources} revision={current.data.rev} />}
      {panel === "access" && !current.isError && current.data?.editable &&
        <ScopeForm key={current.data.rev} id={id} stage={stage} rev={current.data.rev} current={current.data.sources} refresh={() => void current.refetch()} close={() => setPanel(null)} />}
      {open && (panel === "recovery" || !current.data?.editable) && <div className="org-actions"><button type="button"
        className="btn-outline btn-row-level" onClick={() => setPanel(null)}>Close</button></div>}
      </div>;
  return embedded ? <div data-testid="assistant-observation-access">{contents}</div> : <Sheet title="Observation access" testId="assistant-observation-access">{contents}</Sheet>;
}

function ScopeForm({ id, stage, rev, current, refresh, close }: {
  id: string; stage: string; rev: number; current: ObservationSources | null; refresh: () => void; close: () => void;
}) {
  const [draft, setDraft] = useState<ObservationSources | null>(current);
  const setup = useOrgOnboardingStatus();
  const [historyPending, setHistoryPending] = useState(false);
  const save = useMutation({ retry: false, mutationFn: (value: ObservationSources) => postObservationScope(id, rev, value), onSuccess: () => { refresh(); close(); } });
  const retryable = save.isError && save.error instanceof ApiError && save.error.code === "observation_scope_validation";
  return <>
    <div className="contents" inert={save.isPending}>
    {draft === null
      ? <p>{stage === "acts" ? "This assistant has no explicit observation access." : "This assistant uses its existing observation settings."} Choose access to set it explicitly.</p>
      : <ObservationSourceFields value={draft} set={setDraft} assistant={id} onHistoryPending={setHistoryPending} historyReady={setup.data?.historyReady === true && !setup.isError} />}
    </div>
    {save.isPending && <p role="status">Checking access and saving your selection. Large histories can take longer.</p>}
    {retryable && <p role="alert">Nothing was saved. Your selection is still here. Check the folders and sessions or try saving again.</p>}
    {historyPending && <p role="status">Apply the selected observation start or keep the current start before saving.</p>}
    {save.isError && !retryable && <div className="org-actions"><p role="alert">Access could not be confirmed.</p><button type="button" className="btn-outline btn-row-level"
      onClick={() => { save.reset(); refresh(); }}>Reload saved access</button></div>}
    <div className="org-actions">
      <button type="button" className="btn-outline btn-row-level" disabled={save.isPending} onClick={close}>Cancel</button>
      {draft === null
        ? <button type="button" className="btn-primary" onClick={() => setDraft(NO_OBSERVATION)}>Choose new access</button>
        : <button type="button" className="btn-primary" disabled={historyPending || !completeObservationChoice(draft) || save.isPending || (save.isError && !retryable)}
          onClick={() => save.mutate(draft)}>Save observation access</button>}
    </div>
  </>;
}
