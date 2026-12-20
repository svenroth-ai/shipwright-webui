import { useEffect, useRef, useReducer, useState } from "react";
import { useOrgOnboardingStatus } from "../../../hooks/useOrgOnboardingStatus";
import { completeObservationChoice, NO_OBSERVATION, ObservationSourceFields } from "../../org/ObservationSourceFields";
import { INITIAL_STATE, assistantWizardReducer, pathLines, type AssistantWizardAnswers } from "./assistantWizardState";
import { PlaceStep } from "./PlaceStep";
import type { ExistingAssistant } from "./SkillStep";
import type { useCreateAssistant } from "./useAssistantWizardQueries";
import { WizardStep } from "./WizardStep";
import { RootsFields } from "./wizardFields";

export function WatcherWizard({ assistants, create, back }: {
  assistants: ExistingAssistant[];
  create: ReturnType<typeof useCreateAssistant>;
  back: () => void;
}) {
  const [sources, setSources] = useState(NO_OBSERVATION);
  const [focus, setFocus] = useState("");
  const [place, setPlace] = useState(false);
  const step = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const heading = step.current?.querySelector("h1");
    heading?.focus({ preventScroll: true });
    step.current?.scrollIntoView({ block: "start" });
  }, [place]);
  const [state, dispatch] = useReducer(assistantWizardReducer, {
    ...INITIAL_STATE,
    answers: { ...INITIAL_STATE.answers, stage: "watches", outputName: "Observations", checkedSkill: "leadwright-observer" },
  });
  const readRoots = pathLines(state.answers.readRoots);
  const { protectedReadRoots } = state.answers;
  const updateFolders = (patch: Partial<AssistantWizardAnswers>) => {
    const nextReads = patch.readRoots === undefined ? readRoots : pathLines(patch.readRoots);
    const nextProtected = patch.protectedReadRoots ?? protectedReadRoots;
    if (readRoots.some((root) => !nextReads.includes(root)) || protectedReadRoots.some((root) => !nextProtected.includes(root))) {
      setSources(NO_OBSERVATION);
    }
    dispatch({ t: "set", patch });
  };
  const setup = useOrgOnboardingStatus();
  const available = !setup.isError && setup.data?.setup === "ready" && setup.data.watcherReady === true;
  const hasSource = completeObservationChoice(sources) && (sources.claude.mode !== "none" || sources.codex.mode !== "none");
  const validFocus = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u.test(focus);
  if (place) return <div ref={step} className="min-w-0"><PlaceStep answers={state.answers} dispatch={dispatch} assistants={assistants} taskStatus={undefined}
    create={create} sources={sources} setSources={setSources} watcher={{ focus, back: () => setPlace(false) }} /></div>;
  const blocker = setup.isPending ? "Checking whether Watcher setup is available…" : !available
    ? "Watcher setup is unavailable. Check the Leadwright installation in Settings."
    : readRoots.length === 0 ? "Add an allowed read folder first."
    : !validFocus ? "Use one line for the learning focus." : "Choose at least one session or project.";
  return (
    <div ref={step} className="min-w-0"><WizardStep step={0} total={2} testId="watcher-sources" question="What should the watcher observe?"
      hint="Allow the folders it may read, then choose specific sessions or follow future sessions in a project."
      onBack={back} onNext={() => setPlace(true)} nextDisabled={!available || !hasSource || !validFocus} blocker={blocker}>
      {available && <>
        <RootsFields answers={state.answers} set={updateFolders} readOnly />
        {readRoots.length > 0 && <ObservationSourceFields value={sources} set={setSources} watcherFolders={{ readRoots, protectedReadRoots }} />}
      </>}
      <p className="org-muted">Once Leadwright is running, it checks for new observations about every 10 minutes. The watcher is scheduled to review them every 15 minutes.</p>
      <label className="aw-label" htmlFor="watcher-focus">Learning focus (optional)</label>
      <input id="watcher-focus" className="wz-input wz-line" maxLength={500} value={focus}
        onChange={(event) => setFocus(event.target.value)} placeholder="For example, how I review releases" />
    </WizardStep></div>
  );
}
