import { MenuSelect } from "../../common/MenuSelect";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronRight, ClipboardCheck, FileText, GitBranch, History, MessageSquare, SlidersHorizontal } from "lucide-react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import type { WorkOutput, WorkSnapshot } from "../../../lib/workApi";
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
  const run = work.runs?.filter(item=>item.outputId === row?.id).at(-1);
  const nextStep = run?.steps.findIndex(step=>step.assistant===run.next && step.status!=="done" && step.status!=="skipped") ?? -1;
  const nextOwner = row?.next ?? run?.next ?? work.assignments.find(assignment=>assignment.next)?.next;
  const reviewable = row?.itemId && row.output.status === "proposed" &&
    ((row.blocked.length === 0 && row.next === "you") || (row.blocked.length === 1 && row.blocked[0] === "unchecked"));
  return (
    <section className="work-reviews-panel studio-panel studio-work" aria-label="Work and reviews" data-testid="assistant-work-reviews">
      <div className="studio-priority work-page-heading">
        <div className="studio-priority-copy">
          <p className="studio-eyebrow"><GitBranch size={18} aria-hidden="true"/>{nextStep >= 0 && run ? "Step "+(nextStep+1)+" of "+run.steps.length : "Work and reviews"}</p>
          <h2>{row?.output.name ?? (run?.brief || (work.planCurrent === false ? "Review the planned process" : "Current work"))}</h2>
          <p>{nextOwner ? "Next: "+nameOf(nextOwner) : row ? versionLabel(row)+" · "+integrityText[row.integrity] : "Follow the recorded work and review progress."}</p>
        </div>
        {tab === "current" && reviewable && <Link className="btn-primary studio-primary" to="/inbox">{row.integrity === "unchecked" ? "Check version in Inbox" : "Review in Inbox"} <ArrowUpRight size={16}/></Link>}
        {tab === "rules" && <button type="button" className="btn-outline studio-primary" onClick={()=>setTab("current")}>Back to current work</button>}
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
              <h3>Progress</h3>{run && <span className="work-muted">{run.steps.filter(step=>step.status==="done").length} completed</span>}
            </div>
            <div className="studio-work-well">
            {groups.length > 1 && (
              <label className="work-select">
                Choose work
                <MenuSelect aria-label="Choose work" className="org-control"
                  value={row?.groupId}
                  onChange={nextValue => setSelected(newestByGroup.get(nextValue)?.id)}
                >
                  {groups.map((item) => (
                    <option key={item.groupId} value={item.groupId}>
                      {item.output.name} · {dateText(item.output.at)}
                    </option>
                  ))}
                </MenuSelect>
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
              <ProcessRuns work={work} nameOf={nameOf} outputId={row?.id} key={row?.id ?? "unsubmitted"} compact />
            ) : null}
            {row && work.runs?.some((run) => run.outputId === undefined) && (
              <ProcessRuns work={work} nameOf={nameOf} key="unsubmitted" />
            )}
            {row && !run && <OutputTimeline row={row} nameOf={nameOf} />}
            {work.assignments.length > 0 && !run && (
              <section className="work-assignments">
                <h3>
                  <GitBranch size={16} aria-hidden="true" /> Assignments
                </h3>
                <AssignmentTree assignments={work.assignments} nameOf={nameOf} />
              </section>
            )}
            </div>
          </div>
          <aside className="work-card work-summary">
            <h3>
              {row
                ? "Review details"
                : work.runs?.some((run) => run.next) || work.assignments.some((assignment) => assignment.next)
                  ? "Next owner"
                  : "Responsibility"}
            </h3>
            <div className="studio-work-well">
            {row ? (
              <>
                <details className="studio-review-row">
                  <summary><FileText size={17} aria-hidden="true"/><span><strong>{row.output.name}</strong><small>{versionLabel(row)} · {integrityText[row.integrity]}</small></span><ChevronRight size={16} aria-hidden="true"/></summary>
                  <p>Submitted by {nameOf(row.output.assistant)} · {dateText(row.output.at)}</p>
                  <p>{row.next ? "Next: " + nameOf(row.next) : row.output.status === "approved" ? "Decision recorded" : row.output.status === "rejected" ? "Changes needed" : "Next step not recorded"}</p>
                </details>
                {row.blocked.length > 0 && (
                  <ul className="work-blocks">
                    {row.blocked.map((reason) => (
                      <li key={reason}>
                        {blockText[reason] ?? "This version needs attention before it can continue."}
                      </li>
                    ))}
                  </ul>
                )}

                {[true,false].map(required=>{
                  const reviews=row.reviews.filter(review=>review.required===required);
                  const Icon=required ? ClipboardCheck : MessageSquare;
                  const passed=reviews.filter(review=>review.status==="passed");
                  return <details key={String(required)} className="studio-review-row">
                    <summary><Icon size={17} aria-hidden="true"/><span><strong>{required ? "Required reviews" : "Optional feedback"}</strong><small>{required ? passed.length+" of "+reviews.length+" passed" : reviews.length+" requested"}</small></span><ChevronRight size={16} aria-hidden="true"/></summary>
                    {reviews.length ? <ul>{reviews.map(review=><li key={review.id}><strong>{nameOf(review.reviewer)}</strong><p>{review.status==="passed" ? "Passed" : review.status==="changes" ? "Changes requested" : review.status==="stale" ? "Outdated" : "Waiting for review"} · {review.brief}</p>{review.feedback && <p>{review.feedback}</p>}</li>)}</ul> : <p>No requests recorded.</p>}
                  </details>;
                })}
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
            </div>
          </aside>
        </div>
      )}
      <footer className="studio-footer studio-work-footer">
        {row && <details className="studio-history"><summary><History size={16} aria-hidden="true"/> Version history</summary>
          <label className="work-version">View version
            <MenuSelect aria-label="View version" className="org-control" value={row.id} onChange={nextValue => setSelected(nextValue)}>
              {history.map(item=><option key={item.id} value={item.id}>{versionLabel(item)}</option>)}
            </MenuSelect>
          </label>
        </details>}
        {tab==="current" && run && row && <details className="studio-work-records"><summary><FileText size={16} aria-hidden="true"/> Submission and review history</summary><OutputTimeline row={row} nameOf={nameOf}/></details>}
        {tab==="current" && run && work.assignments.length>0 && <details className="studio-work-records"><summary><GitBranch size={16} aria-hidden="true"/> Assignments ({work.assignments.length})</summary><AssignmentTree assignments={work.assignments} nameOf={nameOf}/></details>}
        <button type="button" className="assistant-summary-link" onClick={()=>setTab(tab==="current" ? "rules" : "current")}><SlidersHorizontal size={16} aria-hidden="true"/>{tab === "current" ? "Configure process" : "Current work"}</button>
      </footer>
    </section>
  );
}
