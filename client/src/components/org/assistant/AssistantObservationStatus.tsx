import { Activity } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchObservationStatus, type ObservationSourceStatus, type HistoricalObservationStatus, type HistoricalSessionStatus, type ObservationWakeStatus } from "../../../lib/observationApi";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";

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
          <dt>Pending review</dt><dd>{status.pending ?? "Unknown"}</dd>
          <dt>Excluded for suspected secrets</dt><dd>{status.excluded ?? "Unknown"}</dd>
          <dt>Last attempt</dt><dd>{status.lastAttemptAt === null ? "Unknown" : <time dateTime={status.lastAttemptAt}>{new Date(status.lastAttemptAt).toLocaleString()}</time>}</dd>
          <dt>Last successful scan</dt><dd>{status.lastSuccessAt === null ? "Unknown" : <time dateTime={status.lastSuccessAt}>{new Date(status.lastSuccessAt).toLocaleString()}</time>}</dd>
          <dt>Last batch reviewed</dt><dd>{status.lastReviewAt ? <time dateTime={status.lastReviewAt}>{new Date(status.lastReviewAt).toLocaleString()}</time> : "Unknown"}</dd>
        </dl>
      )}
    </div>
  );
}

const HISTORY_STATES = { queued: "waiting to scan", working: "in progress", ready: "caught up",
  incomplete: "partially available", unavailable: "unavailable" } as const;

function HistoricalStatus({ summary }: { summary: HistoricalObservationStatus | null | undefined }) {
  if (!summary) return null;
  const counts = Object.entries(HISTORY_STATES).flatMap(([key, label]) => {
    const total = summary[key as keyof HistoricalObservationStatus];
    return total > 0 ? [total + " " + label] : [];
  });
  return counts.length > 0 ? <p className="org-muted">Historical intake · {counts.join(", ")}</p> : null;
}

function HistoricalSessions({ sessions }: { sessions?: HistoricalSessionStatus[] | undefined }) {
  if (!sessions?.length) return null;
  return <ul className="org-meta grid gap-2 border-t border-[var(--color-border)] pt-2 [overflow-wrap:anywhere]">
    {sessions.map((session, index) => <li key={session.label + index}>
      <strong>{session.label}</strong> · {session.problem ? LABELS[session.problem] : session.scanOnly && session.state === "ready" ? "scan completed" : HISTORY_STATES[session.state]}
      {session.lastAttemptAt && <> · <time dateTime={session.lastAttemptAt}>{new Date(session.lastAttemptAt).toLocaleString()}</time></>}
      {session.coverage && <ul className="mt-1 grid gap-1">
        <li>{session.coverage.direct} verified human inputs in the scan</li>
        {session.coverage.outsideScope > 0 && <li>{session.coverage.outsideScope} in working folders outside this session’s permission. Use Recover a Codex session to check eligible folders.</li>}
        {session.coverage.unverified > 0 && <li>Skipped for unproven authorship: {session.coverage.unverified}</li>}
        {session.coverage.automatic > 0 && <li>Skipped as automatic or indirect: {session.coverage.automatic}</li>}
        {session.coverage.excluded > 0 && <li>Skipped as empty or generated: {session.coverage.excluded}</li>}
      </ul>}
      {session.replay && typeof session.reviewed === "number" && <p>Re-reviewed inputs: {session.reviewed}{session.active && " · review in progress"}</p>}
    </li>)}
  </ul>;
}

function WakeStatus({ wake }: { wake?: ObservationWakeStatus | undefined }) {
  if (wake === undefined) return null;
  const label = wake.state === "started" ? "Last scheduled session started"
    : wake.state === "unconfirmed" ? "Last scheduled start unconfirmed" : "Last scheduled session could not start";
  return (
    <div className="org-form">
      <p className="font-semibold">{label}</p>
      <time className="org-meta" dateTime={wake.at}>{new Date(wake.at).toLocaleString()}</time>
      {wake.problem === "folder_untrusted" && <p className="org-muted">On the Leadwright host, open Claude Code in this assistant’s work folder and confirm trust for that folder if you recognise it. Leadwright can try again at the next scheduled run.</p>}
    </div>
  );
}

export function AssistantObservationStatus({ id, embedded = false }: { id: string; embedded?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const status = useQuery({
    queryKey: ["org", "observation-status", id],
    queryFn: ({ signal }) => fetchObservationStatus(id, signal),
    retry: false,
  });
  const data = status.data;
  const attention = status.isError || !!data?.claude?.problem || !!data?.codex?.problem || !!(data?.wake && data.wake.state !== "started");
  const sessionCount = data?.sessions?.length;
  const summary = status.isPending ? "Checking sources" : attention ? "Needs attention"
    : sessionCount ? `${sessionCount} recorded ${sessionCount === 1 ? "session" : "sessions"}` : "Scans and review progress";
  const contents = <>
      {status.isPending && <SheetNote testId="observation-status-loading">Loading observation status…</SheetNote>}
      {status.isError && <p className="org-row" role="alert">Could not load observation status.</p>}
      {!status.isPending && !status.isError && <>
        <div className="org-form"><SourceStatus expanded={expanded} name="Claude" status={status.data.claude} />
          <HistoricalStatus summary={status.data.historical?.claude} />
          {expanded && <HistoricalSessions sessions={status.data.sessions?.filter((session) => session.client === "claude")} />}
        </div>
        <div className="org-form"><SourceStatus expanded={expanded} name="Codex" status={status.data.codex} />
          <HistoricalStatus summary={status.data.historical?.codex} />
          {expanded && <HistoricalSessions sessions={status.data.sessions?.filter((session) => session.client === "codex")} />}
        </div>
        <WakeStatus wake={status.data.wake} />
        <p className="org-row org-meta">A scan finds observations. A review processes a batch. Approved learnings appear separately.</p>
      </>}
      <div className="org-row">
        {status.isSuccess && <button type="button" className="btn-outline btn-row-level" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? "Hide details" : "Show details"}</button>}
        <button type="button" className="btn-outline btn-row-level" disabled={status.isFetching} onClick={() => void status.refetch()}>Refresh sources</button>
      </div>
    </>;
  return embedded ? <details className="assistant-activity-details" data-testid="assistant-observation-sources">
    <summary className="assistant-summary-row"><ProfileRowContent icon={Activity} title="Observation status" description={summary}/></summary>
    {contents}
  </details> : <Sheet title="Observation sources" testId="assistant-observation-sources">{contents}</Sheet>;
}
