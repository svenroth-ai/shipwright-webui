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
import { Link, useNavigate } from "react-router-dom";

import { useOrgChart } from "../../../hooks/useOrgChart";
import { daemonStatusLabel, useDaemonStatus } from "../../org/OrgDaemonControls";
import { NO_OBSERVATION } from "../../org/ObservationSourceFields";
import { FlightPlanRail } from "../IntentWizard/FlightPlanRail";
import { PlaceStep } from "./PlaceStep";
import { PurposeStep } from "./PurposeStep";
import { SkillCheckStep } from "./SkillCheckStep";
import { SkillStep, type ExistingAssistant } from "./SkillStep";
import { WakeStep } from "./WakeStep";
import { INITIAL_STATE, assistantWizardReducer, deriveRows } from "./assistantWizardState";
import { useCheckTaskResult, useCreateAssistant, useCreateCheckTask } from "./useAssistantWizardQueries";
import "./assistant-wizard.css";

export function AssistantWizard({ firstAssistant = false }: { firstAssistant?: boolean }) {
  const [state, dispatch] = useReducer(assistantWizardReducer, INITIAL_STATE);
  const [sources, setSources] = useState(NO_OBSERVATION);
  const chart = useOrgChart();
  const navigate = useNavigate();
  // With leadwright.json absent (first assistant) the chart read is a 404: no assistants yet.
  const assistants: ExistingAssistant[] = Object.entries(chart.data?.leads ?? {}).map(([id, l]) => ({ id, name: l.name, skill: l.skill }));
  const task = useCheckTaskResult(state.answers.checkTaskId);
  const createTask = useCreateCheckTask((created) => dispatch({ t: "set", patch: { checkTaskId: created.taskId, checkTaskSkill: created.skill } }));
  const create = useCreateAssistant();
  const daemon = useDaemonStatus(create.isSuccess);
  const a = state.answers;

  if (create.isSuccess) {
    return (
      <div className="wz" data-testid="lead-setup-wizard">
        <div className="wz-left wz-block org-card" data-testid="assistant-wizard-created" role="status">
          <h1 className="wz-q">{create.data.name} is set up</h1>
          <div className="wz-hint">
            It starts in {create.data.stage}. {daemon.data?.status === "running" && !daemon.isError
              ? "Leadwright will pick it up automatically." : daemonStatusLabel(daemon.isError ? undefined : daemon.data ?? create.data.daemon)}
          </div>
          {(daemon.isError || daemon.data?.status !== "running") && <div className="flex flex-wrap gap-2">
            <button type="button" className="aw-link" disabled={daemon.isFetching} onClick={() => void daemon.refetch()}>Check Leadwright status</button>
            <Link className="aw-link" to="/org">Manage Leadwright</Link>
          </div>}
          <div className="wz-foot">
            <Link className="btn-primary" to={`/org/assistants/${encodeURIComponent(create.data.id)}`}>
              Open its page
            </Link>
            <button type="button" className="aw-link" onClick={() => navigate("/org")}>
              Back to the org chart
            </button>
          </div>
        </div>
      </div>
    );
  }

  let body: React.ReactNode;
  switch (state.step) {
    case 0:
      body = <PurposeStep answers={a} dispatch={dispatch} />;
      break;
    case 1:
      body = <SkillStep answers={a} dispatch={dispatch} assistants={assistants} />;
      break;
    case 2:
      body = (
        <SkillCheckStep
          answers={a}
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
    <div className="wz" data-testid="lead-setup-wizard" data-first-assistant={firstAssistant ? "true" : undefined}>
      {body}
      <FlightPlanRail rows={deriveRows(a)} />
    </div>
  );
}
