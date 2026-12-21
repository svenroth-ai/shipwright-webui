/*
 * AssistantWizard — the new-assistant wizard (assistant-sessions WU 9A,
 * AS-13, mockup 9) in the existing wizard shell (`.wz`, StepDots,
 * FlightPlanRail). Replaces the legacy seven-question lead wizard, whose
 * frozen Finish wrote the old org files; this one creates the assistant
 * through Leadwright's CLI (`state create`) and writes no charter.
 *
 * The intent task's state is polled here, not in step 3, so step 5's Finish
 * stays blocked while it runs even after the operator moved on.
 */
import { useReducer, useState } from "react";
import { Link } from "react-router-dom";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { daemonStatusLabel, useDaemonStatus } from "../../org/OrgDaemonControls";
import { NO_OBSERVATION } from "../../org/ObservationSourceFields";
import { FlightPlanRail } from "../IntentWizard/FlightPlanRail";
import { PlaceStep } from "./PlaceStep";
import { CreatorChat } from "./CreatorChat";
import { PurposeStep } from "./PurposeStep";
import { SkillCheckStep } from "./SkillCheckStep";
import { SkillStep, type ExistingAssistant } from "./SkillStep";
import { WatcherWizard } from "./WatcherWizard";
import { WakeStep } from "./WakeStep";
import { INITIAL_STATE, assistantWizardReducer, deriveRows } from "./assistantWizardState";
import { useCheckTaskResult, useCreateAssistant, useCreateCheckTask } from "./useAssistantWizardQueries";
import "./assistant-wizard.css";

export function AssistantWizard({ firstAssistant = false, onWatcherMode }: { firstAssistant?: boolean; onWatcherMode?: (watcher: boolean) => void }) {
  const [state, dispatch] = useReducer(assistantWizardReducer, INITIAL_STATE);
  const [sources, setSources] = useState(NO_OBSERVATION);
  const chart = useOrgChart();
  // With leadwright.json absent (first assistant) the chart read is a 404: no assistants yet.
  const assistants: ExistingAssistant[] = Object.entries(chart.data?.leads ?? {}).map(([id, l]) => ({ id, name: l.name, skill: l.skill }));
  const task = useCheckTaskResult(state.answers.checkTaskId);
  const createTask = useCreateCheckTask((created) => dispatch({ t: "set", patch: { checkTaskId: created.taskId, checkTaskSkill: created.skill } }));
  const create = useCreateAssistant();
  const daemon = useDaemonStatus(create.isSuccess);
  const a = state.answers;
  const [watcher, setWatcher] = useState(false);
  const [creator, setCreator] = useState<{ base?: string } | null>(null);

  if (create.isSuccess) {
    const running = !daemon.isError && (daemon.data ?? create.data.daemon)?.status === "running";
    return (
      <div className={watcher ? "wz !grid-cols-1 mx-auto max-w-3xl" : "wz"} data-testid="lead-setup-wizard">
        <div className="wz-left wz-block org-card" data-testid="assistant-wizard-created">
          <h1 className="wz-q">{create.data.name} {watcher ? "is ready to watch" : "is set up"}</h1>
          <div className="wz-hint" role="status">
            It starts in {watcher ? "Watches" : create.data.stage}. {running
              ? "Leadwright will pick it up automatically." : daemonStatusLabel(daemon.isError ? undefined : daemon.data ?? create.data.daemon)}
          </div>
          <div className="org-actions">
            <Link className="btn-primary" to={`/org/assistants/${encodeURIComponent(create.data.id)}`}>
              Open its page
            </Link>
            {!watcher && <Link className="btn-outline btn-row-level" to={`/org/assistants/${encodeURIComponent(create.data.id)}?skill=improve`}>Explore skill improvements</Link>}
            {a.protectedReadRoots.length > 0 && <Link className="btn-outline btn-row-level"
              to={`/org/assistants/${encodeURIComponent(create.data.id)}?observation=edit`}>Choose individual sessions</Link>}
            <Link className="btn-outline btn-row-level" to="/org">{running ? "Back to the org chart" : "Manage Leadwright"}</Link>
            {!running && <button type="button" className="btn-outline btn-row-level" disabled={daemon.isFetching}
              onClick={() => void daemon.refetch()}>Check Leadwright status</button>}
          </div>
        </div>
      </div>
    );
  }

  if (watcher) {
    return <div className="watcher-host" data-testid="lead-setup-wizard" data-first-assistant={firstAssistant ? "true" : undefined}><WatcherWizard assistants={assistants} create={create} back={() => {
      create.reset();
      setWatcher(false);
      onWatcherMode?.(false);
    }} /></div>;
  }

  let body: React.ReactNode;
  switch (state.step) {
    case 0:
      body = <PurposeStep start={mode => {
        if (mode === "watcher") {
          setWatcher(true);
          onWatcherMode?.(true);
          return;
        }
        setCreator(mode === "new" ? {} : null);
        dispatch({ t: "set", patch: { purpose: mode === "new" ? "Create a new skill" : "Use an existing skill" } });
        dispatch({ t: "next" });
      }} />;
      break;
    case 1:
      body = creator ? <CreatorChat base={creator.base}
        back={() => { if (creator.base) setCreator(null); else dispatch({ t: "back" }); }}
        useSkill={(folder, intent) => {
          dispatch({ t: "pickSkill", choice: { kind: "folder", folder } });
          dispatch({ t: "set", patch: { purpose: intent } });
          dispatch({ t: "next" });
        }} /> : <SkillStep answers={a} dispatch={dispatch} assistants={assistants} onTailor={base => setCreator({ base })} />;
      break;
    case 2:
      body = (
        <SkillCheckStep
          answers={a}
          assistants={assistants}
          dispatch={dispatch}
          createTask={createTask}
          task={{ data: task.data, error: task.error, pollingStopped: task.pollingStopped, refetch: () => void task.refetch() }}
        />
      );
      break;
    case 3:
      body = <WakeStep answers={a} dispatch={dispatch} />;
      break;
    default:
      body = <PlaceStep answers={a} dispatch={dispatch} assistants={assistants} taskStatus={task.data?.status} create={create} sources={sources} setSources={setSources} />;
  }

  return (
    <div className={state.step === 0 ? "wz !grid-cols-1 mx-auto max-w-3xl" : "wz"} data-testid="lead-setup-wizard" data-first-assistant={firstAssistant ? "true" : undefined}>
      {body}
      {state.step > 0 && <FlightPlanRail leadwright rows={deriveRows(a)} />}
    </div>
  );
}
