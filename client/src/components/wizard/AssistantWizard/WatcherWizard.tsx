import { useReducer, useState } from "react";
import { useOrgOnboardingStatus } from "../../../hooks/useOrgOnboardingStatus";
import { NO_OBSERVATION } from "../../org/ObservationSourceFields";
import { INITIAL_STATE, assistantWizardReducer, pathLines, type AssistantWizardAnswers } from "./assistantWizardState";
import { PlaceStep } from "./PlaceStep";
import type { ExistingAssistant } from "./SkillStep";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { WatcherFrame } from "./WatcherFrame";
import { WatcherSources, clientNames, clients, selectedSourceCount } from "./WatcherSources";
import { RootsFields } from "./wizardFields";

const defaultLearning = { learnFromMe: true, followWork: false };
const learningOptions = [
  ["learnFromMe", "Learn from me", "Notice how I give instructions and correct work."],
  ["followWork", "Follow the work", "Track what the agents report, including when I don’t reply."],
] as const;

export function WatcherWizard({ assistants, create, back }: {
  assistants: ExistingAssistant[];
  create: ReturnType<typeof useCreateAssistant>;
  back: () => void;
}) {
  const [sources, setSources] = useState(NO_OBSERVATION);
  const [focus, setFocus] = useState("");
  const [step, setStep] = useState(0);
  const [scopeChange, setScopeChange] = useState<Partial<AssistantWizardAnswers>>();
  const [state, dispatch] = useReducer(assistantWizardReducer, {
    ...INITIAL_STATE,
    answers: { ...INITIAL_STATE.answers, stage: "watches", outputName: "Observations", checkedSkill: "leadwright-observer" },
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

  if (step === 2) return <PlaceStep answers={state.answers} dispatch={dispatch} assistants={assistants} taskStatus={undefined}
    create={create} sources={sources} setSources={setSources} watcher={{
      focus, validFocus: /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u.test(focus), back: () => setStep(1), count,
      learning: <>
        {clients.filter((client) => sources[client].mode !== "none").map((client) => {
          const learning = sources.modes?.[client] ?? defaultLearning;
          return <fieldset key={client} className="watcher-learning"><legend>{clientNames[client]}</legend>
            <div>{learningOptions.map(([key, label, hint]) => <label key={key} className="watcher-list-row">
              <input type="checkbox" checked={learning[key]} onChange={(event) => setSources({
                ...sources, modes: { ...sources.modes, [client]: { ...learning, [key]: event.target.checked } },
              })} />
              <span><strong>{label}</strong><small>{hint}</small></span>
            </label>)}</div>
          </fieldset>;
        })}
        <label className="org-field" htmlFor="watcher-focus">Learning focus (optional)</label>
        <input id="watcher-focus" className="org-control" maxLength={500} value={focus}
          onChange={(event) => setFocus(event.target.value)} placeholder="For example, how I review releases" />
      </>,
    }} />;

  if (step === 1) return <WatcherFrame step={1} testId="watcher-sources" title="What should the watcher observe?"
    hint="Choose the sessions it can learn from." back={() => setStep(0)} next={() => setStep(2)}
    disabled={!available || !selectionCount} count={count} blocker="Choose at least one session or project.">
    <WatcherSources folders={{ readRoots, protectedReadRoots }} value={sources} set={setSources} />
  </WatcherFrame>;

  return <WatcherFrame step={0} testId="watcher-access" title="Which folders can it read?"
    hint="Choose the folders this watcher can access." back={back} next={() => setStep(1)}
    disabled={!available || !readRoots.length || scopeChange !== undefined} count={`${readRoots.length} ${readRoots.length === 1 ? "folder" : "folders"}`}
    blocker={!available ? setup.isPending ? "Checking whether Watcher setup is available…" :
      "Watcher setup is unavailable. Check the Leadwright installation in Settings." :
      scopeChange ? "Confirm the access change or cancel." : "Add an allowed read folder first."}>
    {available && <RootsFields answers={state.answers} set={updateFolders} readOnly />}
    {scopeChange && <div className="org-fieldset" role="group" aria-label="Change access">
      <p>Removing access clears your selected sources. You can select sources again with the new permissions.</p>
      <div className="org-actions">
        <button type="button" className="btn-outline" onClick={() => setScopeChange(undefined)}>Cancel</button>
        <button type="button" className="btn-primary" onClick={() => {
          dispatch({ t: "set", patch: scopeChange });
          setSources(NO_OBSERVATION);
          setScopeChange(undefined);
        }}>Remove access and clear sources</button>
      </div>
    </div>}
  </WatcherFrame>;
}
