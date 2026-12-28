import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, Clock3, AlertCircle } from "lucide-react";
import type { WorkAssignment, WorkOutput, WorkReview } from "../../../lib/workApi";
const assignmentStatus: Record<WorkAssignment["status"], string> = {
  open: "Assigned",
  working: "In progress",
  returned: "Returned",
  blocked: "Needs attention",
  closed: "Completed",
};
const reviewStatus: Record<WorkReview["status"], string> = {
  pending: "Waiting for review",
  passed: "Passed",
  changes: "Changes requested",
  stale: "Outdated",
};
export const integrityText: Record<WorkOutput["integrity"], string> = {
  current: "File matches this version",
  changed: "File has changed",
  unavailable: "File not available",
  reference: "Reference only",
  legacy: "Earlier version · content unverified",
  unchecked: "Content not checked in this overview",
};
export const dateText = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
function Step({
  title,
  status,
  complete,
  attention,
  children,
}: {
  title: string;
  status: string;
  complete?: boolean;
  attention?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="work-step">
      <span
        className="work-step-mark"
        data-complete={!!complete}
        data-attention={!!attention}
        aria-hidden="true"
      >
        {complete ? (
          <Check size={17} strokeWidth={3} />
        ) : attention ? (
          <AlertCircle size={17} />
        ) : (
          <Clock3 size={15} />
        )}
      </span>
      <div className="work-step-content">
        <div className="work-step-heading">
          <h3>{title}</h3>
          <span className="work-step-status">{status}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

export function AssignmentTree({
  assignments,
  nameOf,
}: {
  assignments: WorkAssignment[];
  nameOf: (id: string) => string;
}) {
  const ids = new Set(assignments.map((row) => row.id));
  function branch(parent: string | undefined, visited: Set<string>): ReactNode {
    return assignments
      .filter(
        (row) =>
          !visited.has(row.id) &&
          (parent === undefined ? !row.parent || !ids.has(row.parent) : row.parent === parent),
      )
      .map((row) => {
        const nextVisited = new Set(visited).add(row.id);
        return (
          <li key={row.id} className="work-assignment">
            <div className="work-step-heading">
              <h3>{nameOf(row.assignee)}</h3>
              <span>
                {row.status === "closed" && <Check size={17} strokeWidth={3} aria-hidden="true" />}
                {assignmentStatus[row.status]}
              </span>
            </div>
            <p className="work-muted">Requested by {nameOf(row.owner)}</p>
            <p>{row.brief}</p>
            {row.progress && <p className="work-muted">{row.progress}</p>}
            {row.next && <p className="work-muted">Next: {nameOf(row.next)}</p>}
            {row.itemId && row.next === "you" && (
              <Link to="/inbox" className="ax-btn2">
                Review assignment in Inbox
              </Link>
            )}
            {row.taskId && (
              <Link to={`/tasks/${encodeURIComponent(row.taskId)}`} className="ax-btn2">
                Open task
              </Link>
            )}
            <details>
              <summary>Assignment details</summary>
              <p>
                {row.messages} messages · {row.corrections} correction cycles · {row.attempts} unsuccessful
                attempts
              </p>
              <time>{dateText(row.at)}</time>
            </details>
            {assignments.some((child) => child.parent === row.id) && (
              <ul className="work-assignment-children">{branch(row.id, nextVisited)}</ul>
            )}
          </li>
        );
      });
  }
  return <ul className="work-assignment-list">{branch(undefined, new Set())}</ul>;
}

export function OutputTimeline({ row, nameOf }: { row: WorkOutput; nameOf: (id: string) => string }) {
  const output = row.output;
  const outputDone =
    output.status === "approved" && (row.integrity === "current" || row.integrity === "reference");
  return (
    <ol className="work-timeline">
      <Step
        title={output.name}
        status={output.status === "draft" ? "Draft" : "Submitted"}
        complete={output.status !== "draft"}
      >
        <p className="work-muted">
          {nameOf(output.assistant)} · {dateText(output.at)}
        </p>
        <p>{integrityText[row.integrity]}</p>
      </Step>
      {row.reviews.map((review) => (
        <Step
          key={review.id}
          title={review.required ? "Required review" : "Optional feedback"}
          status={reviewStatus[review.status]}
          complete={review.status === "passed"}
          attention={review.status === "changes" || review.status === "stale"}
        >
          <p className="work-muted">
            {nameOf(review.reviewer)} · {dateText(review.at)}
          </p>
          <p>{review.brief}</p>
          {review.feedback && (
            <details>
              <summary>Feedback</summary>
              <p>{review.feedback}</p>
            </details>
          )}
        </Step>
      ))}
      {output.status !== "draft" && (
        <Step
          title="Final decision"
          status={
            outputDone
              ? row.integrity === "reference"
                ? "Reference approved"
                : "Approved"
              : output.status === "approved"
                ? "Earlier approval"
                : output.status === "rejected"
                  ? "Rejected"
                  : row.blocked.length
                    ? "Blocked"
                    : "Waiting"
          }
          complete={outputDone}
          attention={output.status === "rejected" || row.integrity === "changed"}
        >
          <p className="work-muted">
            {row.decidedBy
              ? nameOf(row.decidedBy)
              : output.approvedBy
                ? nameOf(output.approvedBy)
                : row.next
                  ? nameOf(row.next)
                  : "Decision pending"}
          </p>
          {output.reason && <p>{output.reason}</p>}
        </Step>
      )}
    </ol>
  );
}
