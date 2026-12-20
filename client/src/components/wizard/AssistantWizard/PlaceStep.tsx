/*
 * Step 5 — name, place, roots, budget, and Finish (WU 9A, AS-13). Finish is
 * `leadwright state create <id> --stdin` on the server, with the operator
 * secret (never in the browser). It shows its pending state, and the error
 * copy tells a network failure apart from a server that answered and refused
 * (WU B2 review carry-over). Roots and budget are shared with the assistant
 * page's Edit dialogs (`wizardFields.tsx`, WU 9B).
 */
import { useEffect, useState } from "react";
import { wizardErrorText } from "../../../lib/assistantWizardApi";
import { daemonStatusLabel, useDaemonStatus } from "../../org/OrgDaemonControls";
import { completeObservationChoice, ObservationSourceFields } from "../../org/ObservationSourceFields";
import { WrappedSelect } from "../../common/WrappedSelect";
import type { ObservationSources } from "../../../lib/assistantWizardApi";
import type { ExistingAssistant } from "./SkillStep";
import { WizardStep } from "./WizardStep";
import { buildAssistantRecord, finishCheck, type AssistantWizardAction, type AssistantWizardAnswers } from "./assistantWizardState";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { BudgetField, RootsFields } from "./wizardFields";

interface PlaceStepProps {
  answers: AssistantWizardAnswers;
  dispatch: (a: AssistantWizardAction) => void;
  assistants: ExistingAssistant[];
  taskStatus: string | undefined;
  create: ReturnType<typeof useCreateAssistant>;
  sources: ObservationSources;
  watcher?: { focus: string; back: () => void };
  setSources: (sources: ObservationSources) => void;
}

export function PlaceStep({ answers, dispatch, assistants, taskStatus, create, sources, setSources, watcher }: PlaceStepProps) {
  const daemon = useDaemonStatus();
  const [startRequested, setStartRequested] = useState(false);
  const status = daemon.isError ? undefined : daemon.data;
  const stopped = status?.status === "stopped";
  useEffect(() => { if (!stopped) setStartRequested(false); }, [stopped]);
  const startDaemon = stopped && startRequested;
  const set = (patch: Partial<AssistantWizardAnswers>) => dispatch({ t: "set", patch });
  const check = finishCheck(answers, assistants.map((a) => a.id), taskStatus);
  const manager = assistants.find((assistant) => assistant.id === answers.reportsTo);
  const finish = () => {
    const { id, record } = buildAssistantRecord(answers);
    create.mutate({ id, record: { ...record, observationSources: sources, ...(watcher ? { watcherFocus: watcher.focus.trim() } : {}) }, startDaemon, ...(watcher ? { watcher: true } : {}) });
  };

  return (
    <WizardStep
      step={watcher ? 1 : 4}
      total={watcher ? 2 : undefined}
      testId="assistant-wizard-step-place"
      question={watcher ? "Name, reporting and budget" : "Name, place, folders and budget"}
      hint={watcher ? "Your watcher’s observations stay with this assistant. You can change its skill or stage later."
        : "Its working folder is made for it in Leadwright's leads folder. Folders below are what it may read and write besides that."}
      onBack={create.isPending ? undefined : watcher?.back ?? (() => dispatch({ t: "back" }))}
      onNext={finish}
      nextLabel={create.isPending ? "Creating…" : watcher ? "Create watcher" : "Finish"}
      nextDisabled={!check.ok || !completeObservationChoice(sources) || create.isPending || create.isSuccess}
      blocker={create.isPending ? "Leadwright is creating the assistant…" : check.blocker}
    >
      <label className="aw-label" htmlFor="assistant-wizard-name">
        Name
      </label>
      <input
        id="assistant-wizard-name"
        className="wz-input wz-line"
        data-testid="assistant-wizard-name"
        value={answers.name}
        onChange={(e) => dispatch({ t: "setName", name: e.target.value })}
      />
      <label className="aw-label" htmlFor="assistant-wizard-id">
        Id (lowercase, used in folder names)
      </label>
      <input
        id="assistant-wizard-id"
        className="wz-input wz-line"
        data-testid="assistant-wizard-id"
        value={answers.id}
        onChange={(e) => dispatch({ t: "setId", id: e.target.value })}
      />
      <label className="aw-label" htmlFor="assistant-wizard-reports-to">
        Place in the org chart
      </label>
      <WrappedSelect
        fill
        id="assistant-wizard-reports-to"
        className="sw-select org-control"
        data-testid="assistant-wizard-reports-to"
        value={answers.reportsTo ?? ""}
        selectedLabel={manager ? `Under ${manager.name}` : "Directly under you"}
        onChange={(e) => set({ reportsTo: e.target.value === "" ? null : e.target.value })}
      >
        <option value="">Directly under you</option>
        {assistants.map((a) => (
          <option key={a.id} value={a.id}>
            Under {a.name}
          </option>
        ))}
      </WrappedSelect>
      {watcher === undefined && <RootsFields answers={answers} set={set} />}
      {watcher === undefined && <section className="org-fieldset mt-4" aria-label="Observation access">
        <h2 className="font-semibold">Observation access</h2>
        <ObservationSourceFields value={sources} set={setSources} />
      </section>}
      <BudgetField answers={answers} set={set} />
      {stopped ? (
        <label className="org-choice sw-switch-row mt-3"><input type="checkbox" className="sw-switch" checked={startDaemon}
          onChange={(e) => setStartRequested(e.target.checked)} /><span>Start Leadwright after saving</span></label>
      ) : (
        <div className="org-actions mt-3">
          <p role="status">{daemon.isPending ? "Checking Leadwright…" : status?.status === "running"
            ? "Leadwright is running and will pick up the assistant automatically." : daemonStatusLabel(status)}</p>
          {status?.status !== "running" && status?.transition === undefined && !daemon.isPending &&
            <button type="button" className="btn-outline btn-row-level" disabled={daemon.isFetching} onClick={() => void daemon.refetch()}>Check again</button>}
        </div>
      )}
      {create.isError ? (
        <p className="aw-error" role="alert" data-testid="assistant-wizard-finish-error">
          {wizardErrorText(create.error, true)}
        </p>
      ) : null}
    </WizardStep>
  );
}
