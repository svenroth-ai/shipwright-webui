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

function SourceStatus({ name, status }: { name: string; status: ObservationSourceStatus | null }) {
  return (
    <div className="org-row min-w-0 flex-col items-stretch">
      <h3 className="font-medium">{name}</h3>
      <p>{status === null ? "Status unknown" : status.problem === null ? (status.lastAttemptAt === null ? "Status unknown" : "Scan completed") : LABELS[status.problem]}</p>
      {status !== null && (
        <dl className="org-meta m-0 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-2 break-words">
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
  const status = useQuery({
    queryKey: ["org", "observation-status", id],
    queryFn: ({ signal }) => fetchObservationStatus(id, signal),
    retry: false,
  });
  return (
    <Sheet title="Observation sources" testId="assistant-observation-sources">
      <>
        {status.isPending && <SheetNote testId="observation-status-loading">Loading observation status…</SheetNote>}
        {status.isError && <p role="alert" className="org-row m-0">Could not load observation status.</p>}
        {!status.isPending && !status.isError && <>
          <SourceStatus name="Claude" status={status.data.claude} />
          <SourceStatus name="Codex" status={status.data.codex} />
        </>}
        <div className="org-row">
          <button type="button" className="ax-btn2" disabled={status.isFetching} onClick={() => void status.refetch()}>Refresh sources</button>
        </div>
      </>
    </Sheet>
  );
}
