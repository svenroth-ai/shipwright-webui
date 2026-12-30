import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { useOrgChart } from "../../../hooks/useOrgChart";
import { fetchAssistantWork, workKey, type WorkSnapshot } from "../../../lib/workApi";
import { WorkReviewsPanel } from "./WorkReviewsPanel";
import { ReviewRulesEditor } from "./ReviewRulesEditor";

export function AssistantWorkReviews({
  view,
  processOutline,
  onActivity,
}: {
  view: AssistantPageView;
  processOutline?: string[];
  onActivity?: () => void;
}) {
  const chart = useOrgChart();
  const people = chart.data?.leads ?? {};
  const work = useQuery({
    queryKey: workKey(view.id),
    queryFn: () => fetchAssistantWork(view.id),
    retry: false,
    refetchInterval: (query) =>
      query.state.data &&
      (query.state.data.assignments.some((row) => row.status !== "closed") ||
        query.state.data.outputs.some(
          (row) => row.output.status === "proposed" && !row.blocked.includes("superseded"),
        ) ||
        query.state.data.runs?.some((row) => row.status !== "closed"))
        ? 30_000
        : false,
  });
  const [editing, setEditing] = useState<WorkSnapshot>();
  const nameOf = (id: string) => (id === "you" ? "You" : (people[id]?.name ?? id));
  if (work.data === null) return null;
  if (work.isPending)
    return (
      <p className="org-note" role="status">
        Loading work and reviews…
      </p>
    );
  if (work.isError || !work.data)
    return (
      <div className="org-note" role="alert">
        Work and reviews could not be loaded.{" "}
        <button type="button" className="btn-outline btn-row-level" onClick={() => void work.refetch()}>
          Try again
        </button>
      </div>
    );
  const snapshot = work.data;
  const approverStage = view.approver ? people[view.approver.id]?.stage : undefined;
  const finalLabel = !view.approver
    ? "Final decision"
    : approverStage === "watches"
      ? "Approver unavailable"
      : approverStage === "acts" && (view.trustsApprover || view.trustsRejections)
        ? view.trustsApprover && view.trustsRejections
          ? "Trusted final decision"
          : "Trusted decisions and recommendations"
        : "Recommendation for your decision";
  return (
    <>
      <WorkReviewsPanel
        view={view}
        work={snapshot}
        nameOf={nameOf}
        processOutline={processOutline}
        onActivity={onActivity}
        finalLabel={finalLabel}
        onEditRules={() => setEditing(snapshot)}
      />
      {editing && (
        <ReviewRulesEditor
          view={view}
          snapshot={editing}
          people={people}
          close={() => setEditing(undefined)}
        />
      )}
    </>
  );
}
