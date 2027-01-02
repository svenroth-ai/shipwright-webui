import { useReducer, useState } from "react";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { useOrgOnboardingStatus } from "../../../hooks/useOrgOnboardingStatus";
import { NO_OBSERVATION } from "../../org/ObservationSourceFields";
import { INITIAL_STATE, assistantWizardReducer, pathLines, slugify, type AssistantWizardAnswers } from "./assistantWizardState";
import { PlaceStep } from "./PlaceStep";
import type { ExistingAssistant } from "./SkillStep";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { AssistantFormGroup } from "../../org/assistant/AssistantFormGroup";
import { WatcherFrame } from "./WatcherFrame";
import { WatcherSources, clientNames, clients, selectedSourceCount } from "./WatcherSources";
import { emptyLearningFocus, validLearningFocus } from "../../../lib/learningFocus";
import { LearningFocusFields } from "../../org/assistant/LearningFocusFields";
import { RootsFields } from "./wizardFields";
import { creatorWizardSnapshot,restoreCreatorWizard } from "./creatorWizardDraft";
import type { AssistantCreatorSetup } from "../../../lib/skillCreatorApi";

const defaultLearning = { learnFromMe: true, followWork: false };
const learningOptions = [
  ["learnFromMe", "Learn from me", "Notice how I give instructions and correct work."],
  ["followWork", "Follow the work", "Track what the agents report, including when I don’t reply."],
] as const;

export function WatcherWizard({ assistants, create, back, initialSetup, saveDraft, savingDraft, draftStatus }: {
  assistants: ExistingAssistant[];
  create: ReturnType<typeof useCreateAssistant>;
  back: () => void;
  initialSetup?: AssistantCreatorSetup;
  saveDraft?: (value:AssistantCreatorSetup)=>void; savingDraft?:boolean; draftStatus?:string;
}) {
  const restored=restoreCreatorWizard(initialSetup);
  const [sources, setSources] = useState(restored.sources??NO_OBSERVATION);
  const [focus, setFocus] = useState(restored.focus??initialSetup?.observation?.replace(/[\r\n]+/g," ").slice(0,500) ?? "");
  const [step, setStep] = useState(0);
  const [historyPending, setHistoryPending] = useState(false);
  const [scopeChange, setScopeChange] = useState<Partial<AssistantWizardAnswers>>();
  const [state, dispatch] = useReducer(assistantWizardReducer, {
    ...INITIAL_STATE,
    answers: { ...INITIAL_STATE.answers, ...restored.answers, stage: "watches", outputName: "Observations", checkedSkill: "leadwright-observer",
      name: initialSetup?.name ?? restored.answers.name ?? "", id: initialSetup?.id ?? restored.answers.id ?? slugify(initialSetup?.name ?? ""),
      reportsTo: assistants.some(item=>item.id===initialSetup?.reportsTo)?initialSetup!.reportsTo!:null },
  });
  const readRoots = pathLines(state.answers.readRoots);
  const { protectedReadRoots } = state.answers;
  const selectionCount = selectedSourceCount(sources);
  const count = `${selectionCount} selected`;
  const updateFolders = (patch: Partial<AssistantWizardAnswers>) => {
    const nextReads = patch.readRoots === undefined ? readRoots : pathLines(patch.readRoots);
    const nextProtected = patch.protectedReadRoots ?? protectedReadRoots;
    const reduced = readRoots.some((root) => !nextReads.includes(root)) || protectedReadRoots.some((root) => !nextProtected.includes(root));
    if (selectionCount && reduced) setScopeChange(patch);
    else dispatch({ t: "set", patch });
  };
  const setup = useOrgOnboardingStatus();
  const available = !setup.isError && setup.data?.setup === "ready" && setup.data.watcherReady === true;

  const draftControl=saveDraft&&<div className="org-card"><button type="button" className="btn-outline" disabled={savingDraft||create.isPending||historyPending||!!scopeChange} onClick={()=>saveDraft(creatorWizardSnapshot(initialSetup,state.answers,sources,focus))}>Save setup progress</button>{draftStatus&&<p role="status">{draftStatus}</p>}</div>;
  if (step === 2) return <><PlaceStep answers={state.answers} dispatch={dispatch} assistants={assistants} taskStatus={undefined}
    create={create} sources={sources} setSources={setSources} setupSuggestions={initialSetup?.suggestions} watcher={{
      focus, validFocus: state.answers.learningFocus ? validLearningFocus(state.answers.learningFocus) : /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u.test(focus), back: () => setStep(1), count,
      learning: <>
        {clients.filter((client) => sources[client].mode !== "none").map((client) => {
          const learning = sources.modes?.[client] ?? defaultLearning;
          return <AssistantFormGroup key={client} className="watcher-learning" title={clientNames[client]}>
            <div>{learningOptions.map(([key, label, hint]) => <label key={key} className="watcher-list-row">
              <input type="checkbox" checked={learning[key]} onChange={(event) => setSources({
                ...sources, modes: { ...sources.modes, [client]: { ...learning, [key]: event.target.checked } },
              })} />
              <span><strong>{label}</strong><small>{hint}</small></span>
            </label>)}</div>
          </AssistantFormGroup>;
        })}
        {state.answers.learningFocus ? <>
          <LearningFocusFields value={state.answers.learningFocus} onChange={learningFocus=>dispatch({t:"set",patch:{learningFocus}})}/>
          <button type="button" className="btn-outline btn-row-level" onClick={()=>dispatch({t:"set",patch:{learningFocus:undefined}})}>Use simple focus</button>
        </> : <>
          <label className="org-field" htmlFor="watcher-focus">Learning focus (optional)</label>
          <input id="watcher-focus" className="org-control" maxLength={500} value={focus}
            onChange={(event) => setFocus(event.target.value)} placeholder="For example, how I review releases" />
          <button type="button" className="btn-outline btn-row-level" onClick={()=>dispatch({t:"set",patch:{learningFocus:{...emptyLearningFocus,objective:focus}}})}>Define a detailed focus</button>
        </>}
      </>,
    }} />{draftControl}</>;

  if (step === 1) return <><WatcherFrame step={1} testId="watcher-sources" title="What should the watcher observe?"
    hint="Choose the sessions it can learn from." back={() => setStep(0)} next={() => setStep(2)}
    disabled={!available || !selectionCount || historyPending} count={count}
    blocker={historyPending ? "Apply the selected observation start or keep the current start." : "Choose at least one session or project."}>
    <WatcherSources folders={{ readRoots, protectedReadRoots }} value={sources} set={setSources} onHistoryPending={setHistoryPending} historyReady={setup.data?.historyReady === true} />
  </WatcherFrame>{draftControl}</>;

  return <><WatcherFrame step={0} testId="watcher-access" title="Which folders can it read?"
    hint="Choose the folders this watcher can access." back={back} next={() => setStep(1)}
    disabled={!available || !readRoots.length || scopeChange !== undefined} count={`${readRoots.length} ${readRoots.length === 1 ? "folder" : "folders"}`}
    blocker={!available ? setup.isPending ? "Checking whether Watcher setup is available…" :
      "Watcher setup is unavailable. Check the Leadwright installation in Settings." :
      scopeChange ? "Confirm the access change or cancel." : "Add an allowed read folder first."}>
    {available && <RootsFields answers={state.answers} set={updateFolders} readOnly />}
    <ConfirmDialog leadwright open={scopeChange !== undefined} title="Change access?" testId="watcher-confirm-access"
      text="Removing access clears your selected sources. You can select sources again with the new permissions."
      keepLabel="Cancel" confirmLabel="Remove access and clear sources" onKeep={() => setScopeChange(undefined)}
      onConfirm={() => {
        if (!scopeChange) return;
        dispatch({ t: "set", patch: scopeChange });
        setSources(NO_OBSERVATION);
        setScopeChange(undefined);
      }} />
  </WatcherFrame>{draftControl}</>;
}
