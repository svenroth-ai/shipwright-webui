import { suggestionLabels, type SetupSuggestion } from "../../../lib/setupSuggestions";
import { MenuSelect } from "../../common/MenuSelect";
/*
 * Step 5 — name, place, roots, budget, and Finish (WU 9A, AS-13). Finish is
 * `leadwright state create <id> --stdin` on the server, with the operator
 * secret (never in the browser). It shows its pending state, and the error
 * copy tells a network failure apart from a server that answered and refused
 * (WU B2 review carry-over). Roots and budget are shared with the assistant
 * page's Edit dialogs (`wizardFields.tsx`, WU 9B).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchSharedSkills, sharedSkillKey } from "../../../lib/sharedSkillApi";
import { SharedSkillPicker } from "../../org/assistant/SharedSkillPicker";
import { useEffect, useRef, useState } from "react";
import { wizardErrorText, writeOutcomeUnknown } from "../../../lib/assistantWizardApi";
import { daemonStatusLabel, useDaemonStatus } from "../../org/OrgDaemonControls";
import { completeObservationChoice, ObservationSourceFields } from "../../org/ObservationSourceFields";
import type { ObservationSources } from "../../../lib/assistantWizardApi";
import type { ExistingAssistant } from "./SkillStep";
import { WizardStep } from "./WizardStep";
import { WatcherFrame } from "./WatcherFrame";
import type { ReactNode } from "react";
import { useAssistantModelCatalogue } from "../../../hooks/useAssistantModelCatalogue";
import { useSettings } from "../../../hooks/useSettings";
import { buildAssistantRecord, finishCheck, modelBudgetBlocker, type AssistantWizardAction, type AssistantWizardAnswers } from "./assistantWizardState";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { LearningFocusFields } from "../../org/assistant/LearningFocusFields";
import { emptyLearningFocus, validLearningFocus } from "../../../lib/learningFocus";
import { BudgetField, RootsFields } from "./wizardFields";

interface PlaceStepProps {
  answers: AssistantWizardAnswers;
  dispatch: (a: AssistantWizardAction) => void;
  assistants: ExistingAssistant[];
  taskStatus: string | undefined;
  create: ReturnType<typeof useCreateAssistant>;
  setupSuggestions?: SetupSuggestion[];
  sources: ObservationSources;
  watcher?: { focus: string; validFocus: boolean; back: () => void; count: string; learning: ReactNode };
  setSources: (sources: ObservationSources) => void;
}

export function PlaceStep({ answers, dispatch, assistants, taskStatus, create, sources, setSources, watcher, setupSuggestions }: PlaceStepProps) {
  const daemon = useDaemonStatus();
  const [includeReminders,setIncludeReminders]=useState(true);
  const [sharedOpen, setSharedOpen] = useState(false);
  const shared=useQuery({queryKey:sharedSkillKey(),queryFn:()=>fetchSharedSkills(),enabled:!watcher && sharedOpen,retry:false});
  const [startRequested, setStartRequested] = useState(false);
  const status = daemon.isError ? undefined : daemon.data;
  const stopped = status?.status === "stopped";
  useEffect(() => { if (!stopped) setStartRequested(false); }, [stopped]);
  const startDaemon = stopped && startRequested;
  const set = (patch: Partial<AssistantWizardAnswers>) => dispatch({ t: "set", patch });
  const check = finishCheck(answers, assistants.map((a) => a.id), taskStatus);
  const catalogue = useAssistantModelCatalogue();
  const settings = useSettings().data;
  const modelBlocker = modelBudgetBlocker(answers, settings, catalogue.data?.pricedModels);
  const submitting = useRef(false);
  const unknown = create.isError && writeOutcomeUnknown(create.error);
  const finish = () => {
    if (submitting.current || disabled) return;
    submitting.current = true;
    const { id, record } = buildAssistantRecord(answers);
    create.mutate({ id, record: { ...record, observationSources: sources, ...(includeReminders&&setupSuggestions?.length?{setupSuggestions}:{}), ...(watcher ? { watcherFocus: watcher.focus.trim() } : {}) }, startDaemon, ...(watcher ? { watcher: true } : {}) }, { onError: () => { submitting.current = false; } });
  };

  const ownReference = answers.sharedSkills?.some(row=>row.name===answers.checkedSkill)??false;
  const invalidFocus=answers.learningFocus!==undefined&&!validLearningFocus(answers.learningFocus);
  const disabled = invalidFocus || ownReference || unknown || !!modelBlocker || !check.ok || !completeObservationChoice(sources) || watcher?.validFocus === false || create.isPending || create.isSuccess;
  const blocker = invalidFocus ? "Enter a learning objective or remove the detailed focus." : ownReference ? "Remove the assistant’s own skill from its shared references." : unknown ? "Check the Org page before creating another assistant." : create.isPending
    ? "Checking access and creating the assistant. Large histories can take longer." : watcher?.validFocus === false
    ? "Enter a valid learning focus before continuing." : !completeObservationChoice(sources) ? "Choose what to learn for each selected client." : modelBlocker ?? check.blocker;
  const nameField = <>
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
  </>;
  const identifier = <>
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
  </>;
  const reporting = <>
      <label className="aw-label" htmlFor="assistant-wizard-reports-to">
        {watcher ? "Reports to" : "Place in the org chart"}
      </label>
      <MenuSelect

        id="assistant-wizard-reports-to"
        className="sw-select org-control"
        data-testid="assistant-wizard-reports-to"
        value={answers.reportsTo ?? ""}

        onChange={nextValue => set({ reportsTo: nextValue === "" ? null : nextValue })}
      >
        <option value="">Directly under you</option>
        {assistants.map((a) => (
          <option key={a.id} value={a.id}>
            Under {a.name}
          </option>
        ))}
      </MenuSelect>
  </>;
  const schedule = <>
      {!!setupSuggestions?.length&&<section className="org-form grid gap-2"><label className="flex items-center gap-2"><input type="checkbox" checked={includeReminders} onChange={event=>setIncludeReminders(event.target.checked)}/>Keep {setupSuggestions.length} setup reminders</label><ul>{setupSuggestions.map((item,index)=><li key={`${item.target}-${index}`}><strong>{suggestionLabels[item.target]}</strong> {item.text}</li>)}</ul><p className="org-meta">These appear on the assistant’s readiness page. Your explicit settings above determine its access and behavior.</p></section>}
      {watcher && <p className="org-muted">Leadwright checks for new observations about every 10 minutes and schedules a review every 15 minutes.</p>}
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
  </>;
  const error = create.isError && <p className="aw-error" role="alert" data-testid="assistant-wizard-finish-error">{wizardErrorText(create.error, true)}</p>;
  if (watcher) return <WatcherFrame step={2} testId="assistant-wizard-step-place" title="Set up your watcher"
    hint="This watcher learns from your work. You decide when to turn those lessons into a skill."
    back={create.isPending ? undefined : watcher.back} next={finish} disabled={disabled} blocker={blocker} count={watcher.count}
    label={create.isPending ? "Creating…" : "Create watcher"}>
    <div className="contents" inert={create.isPending || unknown}>
    <section className="watcher-settings-fields" aria-labelledby="watcher-details-title">
      <h2 id="watcher-details-title">Watcher details</h2>
      <div className="watcher-details-fields"><div>{nameField}</div><div>{reporting}</div></div>
      <details className="watcher-identifier">
        <summary>Folder identifier</summary>
        {identifier}
      </details>
    </section>
    <section className="watcher-settings-fields" aria-labelledby="watcher-learning-title">
      <h2 id="watcher-learning-title">What to learn</h2>{watcher.learning}
    </section>
    <section className="watcher-settings-fields" aria-labelledby="watcher-budget-title">
      <h2 id="watcher-budget-title">Schedule and budget</h2>{schedule}
    </section>
    </div>
    {error}
  </WatcherFrame>;
  return (
    <WizardStep step={4} testId="assistant-wizard-step-place" question="Name, place, folders and budget"
      hint="Its working folder is made for it in Leadwright's leads folder. Folders below are what it may read and write besides that."
      onBack={create.isPending ? undefined : () => dispatch({ t: "back" })} onNext={finish}
      nextLabel={create.isPending ? "Creating…" : "Finish"} nextDisabled={disabled} blocker={blocker}>
      {nameField}{identifier}{reporting}
      <RootsFields answers={answers} set={set} />
      <section className="org-fieldset mt-4" aria-label="Observation access">
        <h2 className="font-semibold">Observation access</h2>
        <ObservationSourceFields value={sources} set={setSources} />
        {answers.learningFocus ? <>
          <LearningFocusFields value={answers.learningFocus} onChange={learningFocus=>set({learningFocus})}/>
          <button type="button" className="btn-outline btn-row-level" onClick={()=>set({learningFocus:undefined})}>Remove detailed focus</button>
        </> : <button type="button" className="btn-outline btn-row-level" onClick={()=>set({learningFocus:{...emptyLearningFocus}})}>Define a detailed learning focus</button>}
      </section>
      {!watcher&&<details className="org-fieldset" onToggle={event=>setSharedOpen(event.currentTarget.open)}>
        <summary>Shared skills (optional){answers.sharedSkills?.length ? ` · ${answers.sharedSkills.length} selected` : ""}</summary>
        {sharedOpen&&shared.isPending&&<p role="status" className="org-muted">Loading shared skills…</p>}
        {shared.data&&<SharedSkillPicker snapshot={shared.data} selected={answers.sharedSkills??[]} onChange={value=>set({sharedSkills:value})} ownSkill={answers.checkedSkill} busy={create.isPending} />}
        {shared.data===null&&<p className="org-muted">Shared skills are unavailable on this Leadwright version.</p>}
        {shared.isError&&<p role="status" className="org-muted">Shared skill references could not be loaded. <button type="button" className="btn-outline btn-row-level" onClick={()=>void shared.refetch()}>Check again</button></p>}
      </details>}
      {schedule}
      {error}
    </WizardStep>
  );
}
