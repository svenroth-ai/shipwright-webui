import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { WorkSnapshot } from "../../../lib/workApi";
import { roles, capabilityName, PlanEditor } from "./ProcessPlanEditor";
const statuses = {
  pending: "Pending",
  waiting: "Waiting",
  done: "Completed",
  skipped: "Not applicable",
  blocked: "Blocked",
  stale: "Outdated",
};
export function ProcessPlan({
  view,
  work,
  nameOf,
  finalLabel,
}: {
  view: AssistantPageView;
  work: WorkSnapshot;
  nameOf: (id: string) => string;
  finalLabel: string;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="work-process-plan">
      <div className="work-section-heading">
        <h3>Planned process</h3>
        {!editing && (
          <button type="button" className="ax-btn2" onClick={() => setEditing(true)}>
            Edit process
          </button>
        )}
      </div>
      {work.planCurrent === false && !editing && (
        <p role="status" className="work-muted">
          A skill or process has changed. Review the steps and save the process before starting work.
        </p>
      )}
      {editing ? (
        <PlanEditor
          view={view}
          work={work}
          nameOf={nameOf}
          finalLabel={finalLabel}
          close={() => setEditing(false)}
        />
      ) : work.workPlan?.length ? (
        <ol className="work-plan-rows">
          {work.workPlan.map((step, index) => (
            <li key={index}>
              <span className="work-plan-number">{index + 1}</span>
              <div>
                <strong>{nameOf(step.assistant)}</strong>
                <p>
                  {step.role === "final" ? finalLabel : roles[step.role]}
                  {step.assistant !== "you" && <> · {capabilityName(work, step)}</>}
                </p>
                {step.scope !== "all" && <p className="work-muted">Only {step.values.join(", ")}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="work-muted">
          No ordered process configured. Work and required reviews can continue without one.
        </p>
      )}
    </section>
  );
}

export function ProcessRuns({
  work,
  nameOf,
  outputId,
  compact = false,
}: {
  work: WorkSnapshot;
  nameOf: (id: string) => string;
  outputId?: string;
  compact?: boolean;
}) {
  const [selected, setSelected] = useState<string>();
  const runs = (work.runs ?? []).filter((row) => row.outputId === outputId);
  const run = runs.find((row) => row.id === selected) ?? runs.at(-1);
  if (!run) return null;
  const nextStep = run.steps.findIndex(step => step.assistant === run.next && step.status !== "done" && step.status !== "skipped");
  return (
    <section className={"work-process-plan"+(compact?" studio-progress":"")}>
      <div className={compact && runs.length===1 ? "sr-only":"work-section-heading"}>
        <h3>{outputId ? "Actual process" : "Work before submission"}</h3>
        {runs.length > 1 && (
          <label>
            Work
            <MenuSelect aria-label="Choose work" className="org-control" value={run.id} onChange={nextValue => setSelected(nextValue)}>
              {[...runs].reverse().map((row) => (
                <option key={row.id} value={row.id}>
                  {row.brief}
                </option>
              ))}
            </MenuSelect>
          </label>
        )}
      </div>
      {compact ? <details className="studio-work-brief"><summary>Work brief</summary><p>{run.brief}</p></details> : <p>{run.brief}</p>}
      {run.status === "blocked" && (
        <p role="status" className="work-muted">
          Work needs attention. Review the blocked steps, permissions and current submitted version.
        </p>
      )}
      {run.next && (!compact || runs.length>1) && <p className="work-process-next"><strong>Next:</strong> {nameOf(run.next)}</p>}
      <ol className="work-plan-rows">
        {run.steps.map((step, index) => (
          <li key={index} data-step-status={step.status} data-next-step={index === nextStep}>
            <span className="work-plan-number" data-done={step.status === "done"}>
              {step.status === "done" ? <Check size={17} strokeWidth={3} /> : index + 1}
            </span>
            <div>
              <strong>{step.assistant === "you" ? roles[step.role] : capabilityName(work, step)}</strong>
              <p>{nameOf(step.assistant)}{step.assistant !== "you" && <> · {roles[step.role]}</>}</p>
              {!compact && <p className="work-muted">{statuses[step.status]}</p>}
              {step.itemId && step.status === "waiting" && run.next === "you" && (
                <Link to="/inbox" className="ax-btn2">
                  Review in Inbox
                </Link>
              )}
            </div>
            {compact && <span className="studio-step-state">{index===nextStep && run.next==="you" ? "Your turn" : statuses[step.status]}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
