import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchObservationStatus, type ObservationSourceStatus } from "../../../lib/observationApi";
import { Sheet, SheetNote } from "./assistantBits";

const LABELS = {
  not_configured: "Not configured",
  access_revoked: "Access withdrawn",
  unsupported_format: "Source format unsupported",
  source_changed: "Source changed",
  read_failed: "Could not read source",
  capacity_reached: "Intake paused at capacity",
};

function SourceStatus({ name, status, expanded }: { expanded: boolean; name: string; status: ObservationSourceStatus | null }) {
  return (
    <div className="grid min-w-0 gap-2">
      <h3 className="font-semibold">{name}</h3>
      <p className="org-muted">{status === null ? "Status unknown" : status.problem === null ? (status.lastAttemptAt === null ? "Status unknown" : "Scan completed") : LABELS[status.problem]}</p>
      {expanded && status !== null && (
        <dl className="org-meta grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-[var(--color-border)] pt-2 [overflow-wrap:anywhere] [&>dd]:font-medium">
          <dt>Pending</dt><dd>{status.pending ?? "Unknown"}</dd>
          <dt>Excluded for suspected secrets</dt><dd>{status.excluded ?? "Unknown"}</dd>
          <dt>Last attempt</dt><dd>{status.lastAttemptAt === null ? "Unknown" : <time dateTime={status.lastAttemptAt}>{new Date(status.lastAttemptAt).toLocaleString()}</time>}</dd>
          <dt>Last successful scan</dt><dd>{status.lastSuccessAt === null ? "Unknown" : <time dateTime={status.lastSuccessAt}>{new Date(status.lastSuccessAt).toLocaleString()}</time>}</dd>
        </dl>
      )}
    </div>
  );
}

export function AssistantObservationStatus({ id }: { id: string }) {
  const [expanded, setExpanded] = useState(false);
  const status = useQuery({
    queryKey: ["org", "observation-status", id],
    queryFn: ({ signal }) => fetchObservationStatus(id, signal),
    retry: false,
  });
  return (
    <Sheet title="Observation sources" testId="assistant-observation-sources">
      {status.isPending && <SheetNote testId="observation-status-loading">Loading observation status…</SheetNote>}
      {status.isError && <p className="org-row" role="alert">Could not load observation status.</p>}
      {!status.isPending && !status.isError && <>
        <div className="org-form"><SourceStatus expanded={expanded} name="Claude" status={status.data.claude} /></div>
        <div className="org-form"><SourceStatus expanded={expanded} name="Codex" status={status.data.codex} /></div>
      </>}
      <div className="org-row">
        {status.isSuccess && <button type="button" className="btn-outline btn-row-level" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? "Hide details" : "Show details"}</button>}
        <button type="button" className="btn-outline btn-row-level" disabled={status.isFetching} onClick={() => void status.refetch()}>Refresh sources</button>
      </div>
    </Sheet>
  );
}
