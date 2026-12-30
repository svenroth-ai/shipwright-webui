import { useState } from "react";
import { Link } from "react-router-dom";
import { GitBranch } from "lucide-react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { WorkOutput, WorkSnapshot } from "../../../lib/workApi";
import { SegmentedControl } from "../../common/SegmentedControl";
import { ProcessRuns } from "./ProcessPlan";
import { WorkRules } from "./WorkRules";
import { AssignmentTree, OutputTimeline, dateText, integrityText } from "./WorkTimeline";
import "./work-reviews.css";
const blockText: Record<string, string> = {
  changed: "The file changed. A new version is needed.",
  "required-review": "A required review is still pending.",
  changes: "A required reviewer requested changes.",
  "rules-changed": "A required review must be repeated for this version.",
  "plan-changed":
    "The planned process changed. The assistant needs a current run and review for this version.",
  unavailable: "The submitted file could not be checked.",
  unchecked: "Open the submitted version to check its content.",
  legacy: "This older submission has no verified content version.",
  reference: "The reference does not verify file content.",
  "reviewer-unavailable": "The required reviewer is unavailable.",
  superseded: "A later version replaced this submission.",
  "unknown-type": "The type of this result must be confirmed.",
  "message-limit": "The assignment reached its message limit.",
  "correction-limit": "The assignment reached its correction limit.",
  "attempt-limit": "Repeated unsuccessful attempts need your help.",
};
const versionLabel = (row: WorkOutput) =>
  row.output.version ? `Version ${row.versionNumber}` : "Earlier submission";

export function WorkReviewsPanel({
  view,
  work,
  nameOf,
  onEditRules,
  onActivity,
  processOutline,
  finalLabel,
}: {
  view: AssistantPageView;
  work: WorkSnapshot;
  nameOf: (id: string) => string;
  onEditRules?: () => void;
  onActivity?: () => void;
  processOutline?: string[];
  finalLabel: string;
}) {
  const [tab, setTab] = useState<"current" | "rules">("current");
  const [selected, setSelected] = useState<string>();
  const newestByGroup = new Map<string, WorkOutput>();
  for (const output of work.outputs) newestByGroup.set(output.groupId, output);
  const groups = [...newestByGroup.values()].reverse();
  const row = work.outputs.find((output) => output.id === selected) ?? groups[0];
  const history = row ? work.outputs.filter((output) => output.groupId === row.groupId).reverse() : [];
  return (
    <section
      className="work-reviews-panel"
      aria-label="Work and reviews"
      data-testid="assistant-work-reviews"
    >
      <div className="work-page-heading">
        <div>
          <h2>Work &amp; reviews</h2>
          <p className="work-muted">
            {view.bundledObserver ? "Watcher · " : ""}
            {view.stage.charAt(0).toUpperCase() + view.stage.slice(1)} ·{" "}
            {view.status === "active" ? "Active" : "Inactive"}
          </p>
        </div>
        <SegmentedControl
          label="Work and review view"
          value={tab}
          onChange={setTab}
          options={[
            { value: "current", label: "Current work" },
            {
              value: "rules",
              label: work.workPlan !== undefined ? "Process" : "Review rules",
            },
          ]}
        />
      </div>
      {tab === "rules" ? (
        <WorkRules
          work={work}
          view={view}
          nameOf={nameOf}
          onEditRules={onEditRules}
          processOutline={processOutline}
          finalLabel={finalLabel}
        />
      ) : (
        <div className="work-review-grid">
          <div className="work-card">
            <div className="work-section-heading">
              <h3>{row ? row.output.name : "Current work"}</h3>
              {row && (
                <label className="work-version">
                  <span className="sr-only">View version</span>
                  <select value={row.id} onChange={(e) => setSelected(e.target.value)}>
                    {history.map((item) => (
                      <option key={item.id} value={item.id}>
                        {versionLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {groups.length > 1 && (
              <label className="work-select">
                Choose work
                <select
                  value={row?.groupId}
                  onChange={(e) => setSelected(newestByGroup.get(e.target.value)?.id)}
                >
                  {groups.map((item) => (
                    <option key={item.groupId} value={item.groupId}>
                      {item.output.name} · {dateText(item.output.at)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {work.truncated && (
              <p className="work-muted" role="status">
                Showing part of the work history.
              </p>
            )}
            {!row &&
              work.assignments.length === 0 &&
              !work.runs?.length &&
              (work.workPlan?.length ? (
                <div className="work-process-plan">
                  {work.planCurrent === false ? (
                    <>
                      <strong>Review the planned process</strong>
                      <p>
                        A skill or process has changed. Review the steps and save the process before starting
                        work.
                      </p>
                      <button type="button" className="ax-btn2" onClick={() => setTab("rules")}>
                        Review planned process
                      </button>
                    </>
                  ) : (
                    <>
                      <strong>Ready for work</strong>
                      <p>
                        Give {view.name} a work brief in its next assistant session. Its recorded process and
                        assignments will appear here as work progresses.
                      </p>
                      <button
                        type="button"
                        className="ax-btn2"
                        onClick={() => {
                          if (onActivity) { onActivity(); return; }
                          const target = document.getElementById("assistant-doing-now-section");
                          target?.scrollIntoView({ block: "start" });
                          target?.focus({ preventScroll: true });
                        }}
                      >
                        See assistant activity
                      </button>
                      <button type="button" className="ax-btn2" onClick={() => setTab("rules")}>
                        View planned process
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <p className="work-muted">No work has been recorded yet.</p>
              ))}
            {work.runs?.length ? (
              <ProcessRuns work={work} nameOf={nameOf} outputId={row?.id} key={row?.id ?? "unsubmitted"} />
            ) : null}
            {row && work.runs?.some((run) => run.outputId === undefined) && (
              <ProcessRuns work={work} nameOf={nameOf} key="unsubmitted" />
            )}
            {row && <OutputTimeline row={row} nameOf={nameOf} />}
            {work.assignments.length > 0 && (
              <section className="work-assignments">
                <h3>
                  <GitBranch size={16} aria-hidden="true" /> Assignments
                </h3>
                <AssignmentTree assignments={work.assignments} nameOf={nameOf} />
              </section>
            )}
          </div>
          <aside className="work-card work-summary">
            <h3>
              {row
                ? "Next decision"
                : work.runs?.some((run) => run.next) || work.assignments.some((assignment) => assignment.next)
                  ? "Next owner"
                  : "Responsibility"}
            </h3>
            {row ? (
              <>
                <strong>
                  {row.next
                    ? nameOf(row.next)
                    : row.output.status === "approved"
                      ? "Decision recorded"
                      : row.output.status === "rejected"
                        ? "Changes needed"
                        : "Next step not recorded"}
                </strong>
                <p>{row.output.name}</p>
                <p>
                  {versionLabel(row)} · {integrityText[row.integrity]}
                </p>
                {row.blocked.length > 0 && (
                  <ul className="work-blocks">
                    {row.blocked.map((reason) => (
                      <li key={reason}>
                        {blockText[reason] ?? "This version needs attention before it can continue."}
                      </li>
                    ))}
                  </ul>
                )}
                {row.itemId &&
                  row.output.status === "proposed" &&
                  ((row.blocked.length === 0 && row.next === "you") ||
                    (row.blocked.length === 1 && row.blocked[0] === "unchecked")) && (
                    <Link className="btn-primary" to="/inbox">
                      {row.integrity === "unchecked" ? "Check version in Inbox" : "Review in Inbox"}
                    </Link>
                  )}
                <hr />
                <dl className="work-summary-figures">
                  <dt>Required reviews</dt>
                  <dd>
                    {row.reviews.filter((review) => review.required && review.status === "passed").length} of{" "}
                    {row.reviews.filter((review) => review.required).length} passed
                  </dd>
                  <dt>Other feedback</dt>
                  <dd>{row.reviews.filter((review) => !review.required).length} requested</dd>
                </dl>
              </>
            ) : (
              <>
                <strong>
                  {nameOf(
                    [...(work.runs ?? [])].reverse().find((run) => run.next)?.next ??
                      [...work.assignments].reverse().find((assignment) => assignment.next)?.next ??
                      view.id,
                  )}
                </strong>
                <p className="work-muted">
                  {work.assignments.length || work.runs?.length
                    ? "Follow the recorded work and assignment progress."
                    : "Work will appear here when an assignment or submission is recorded."}
                </p>
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
