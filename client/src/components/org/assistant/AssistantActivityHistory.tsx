import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, RefreshCw } from "lucide-react";
import type { AssistantPageView } from "../../../lib/assistantApi";
import { AUDIT_KIND_LABELS } from "../../../lib/auditKindLabels";
import { blockDigest } from "../../../lib/orgBlockDigest";
import { ApiError } from "../../../lib/externalApi";
import { fetchLeadAuditLog, type AuditLogEntry } from "../../../lib/orgApi";
import { DEFAULT_WINDOW, MAX_WINDOW, mergeAuditTimelineEntries, type AuditTimelineRow } from "../../../lib/auditTimelineMerge";
import { SegmentedControl } from "../../common/SegmentedControl";
import { OrgViewerDialog } from "../OrgViewerDialog";
import { AssistantFinished } from "./AssistantFinished";
import { AssistantMessages } from "./AssistantMessages";
import { AssistantWakeNow } from "./AssistantWakeNow";

const EVENT_LABELS: Record<string, string> = {
  beat_started: "Scheduled work started",
  beat_completed: "Scheduled work finished",
  beat_failed: "Scheduled work failed",
  beat_timeout: "Scheduled work timed out",
  beat_escalated: "Scheduled work needed attention",
  wake_session_started: "Automatic work started",
  wake_start_refused: "Automatic work could not start",
  wake_session_closed: "Automatic work ended",
  wake_close_failed: "Automatic work could not be closed",
  wake_content_given_up: "Automatic work needs attention",
  task_interrupted: "Task interrupted",
  task_done_requested: "Task completion requested",
  task_record_processed: "Task record processed",
  task_start_unavailable: "Task could not start",
  task_start_unconfirmed: "Task start could not be confirmed",
  session_summary: "Session report",
  session_ended_without_summary: "Session ended without a report",
  loop_brake_hit: "Automatic activity paused by a safety limit",
  learning_promoted: "Confirmed learning recorded",
  learning_not_promoted: "Confirmed learning could not be recorded",
  message_delivered: "Message delivered",
  answer_sent: "Answer sent",
  answer_refused: "Answer not sent",
  request_executed: "Assistant request processed",
  item_executed: "Approved action processed",
  session_context: "Session context checked",
  cli_write: "Assistant setting or record update",
};

const REASON_LABELS: Record<string, string> = {
  budget: "The current budget prevented a start.",
  observer_inbox_full: "The learning review Inbox was full.",
  observer_inbox_unavailable: "The learning review Inbox could not be checked.",
  inactive: "The assistant was inactive.",
  folder_untrusted: "The task folder was not trusted.",
  wakes_per_day: "The daily automatic-start limit was reached.",
  rounds_per_pair_topic: "The message round limit was reached.",
  idle: "The session had no terminal activity.",
  max_duration: "The session reached its maximum duration.",
};

const WAKE_CAUSES: Record<string,string> = {
  schedule: "A scheduled time arrived",
  output_approved: "An output was approved",
  task_done: "A task completed",
  file_changed: "A watched file changed",
  answer_received: "An operator answer arrived",
  message_received: "An assistant message arrived",
  approval_requested: "An approval was requested",
  item_decided: "A decision was made",
  watched_session_stopped: "A watched session ended",
  session_waiting: "A watched session requested input",
};

function asText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function ownLabel(labels: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(labels, key) ? labels[key] : undefined;
}

function eventDescription(entry: AuditLogEntry) {
  const parsed = entry.parsed;
  const kind = asText(parsed?.kind) ?? "";
  const fields = parsed?.data;
  const data = fields && typeof fields === "object" && !Array.isArray(fields) ? fields as Record<string, unknown> : {};
  const reason = asText(data.reason) ?? asText(data.brake) ?? "";
  const stage = asText(data.stage) ?? "";
  const command = asText(data.command);
  const commandTitle = kind === "cli_write" ? ownLabel({
    "state create-watcher":"Watcher setup",
    "state update":"Assistant settings update",
    "learning reconcile":"Checked learning records",
  }, command ?? "") : undefined;
  const title = kind === "wake_session_started" && data.unconfirmed === true ? "Automatic start requested"
    : commandTitle ?? ownLabel(EVENT_LABELS, kind) ?? ownLabel(AUDIT_KIND_LABELS, kind) ?? (parsed ? "Other recorded activity" : "Activity entry could not be read");
  // Free-form audit summaries often contain technical identifiers. Keep the original
  // under Details and surface only recorded operator-facing facts here.
  const report = kind === "session_summary" ? asText(data.sentence) ?? asText(parsed?.summary)?.replace(/^Session: /, "") : undefined;
  const summary = report ?? (kind === "task_record_processed" && Array.isArray(data.did) ? data.did.filter((item): item is string => typeof item === "string").join(" ") : undefined);
  const outcome = asText(data.outcome);
  const wakeCauses = kind === "wake_session_started" && Array.isArray(data.reasons)
    ? [...new Set(data.reasons.flatMap(value => typeof value === "string" && Object.hasOwn(WAKE_CAUSES,value) ? [WAKE_CAUSES[value]] : []))].join("; ")
    : "";
  const cause = ownLabel(REASON_LABELS, reason) ?? ownLabel(REASON_LABELS, stage) ?? (wakeCauses || undefined);
  let next: string | undefined;
  if (kind === "wake_start_refused" || kind === "task_start_unavailable" || kind === "task_start_unconfirmed") {
    next = reason === "observer_inbox_full" ? "Review a pending learning in Inbox." : "Check the current settings or task before trying again.";
  } else if (kind === "task_interrupted" || kind === "wake_close_failed") {
    next = "Check the task status before taking further action.";
  } else if (kind === "loop_brake_hit") {
    next = reason === "wakes_per_day" ? "Eligible work can continue after the next local midnight." : "Check the Inbox for an open notice.";
  }
  const status = outcome === "applied" || outcome === "done" ? "Completed"
    : outcome === "failed" || outcome === "refused" ? "Could not complete"
    : outcome === "waiting" ? "Waiting" : outcome === "unchanged" ? "No change"
    : kind === "wake_session_started" && data.unconfirmed === true ? "The start was not confirmed"
    : kind === "task_done_requested" && typeof data.sent === "boolean" ? (data.sent ? "Close requested" : "Close request failed")
    : kind === "task_record_processed" && typeof data.recorded === "number" && typeof data.rejected === "number" ? `${data.recorded} learnings recorded, ${data.rejected} refused`
    : undefined;
  return { title, summary, cause, status, next };
}

function dayLabel(at: number | null) {
  return at === null ? "Unknown date" : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function unchangedEntryKey(row: AuditTimelineRow): string | undefined {
  const parsed = row.entry.parsed;
  const data = parsed?.data;
  if (parsed?.kind !== "cli_write" || !data || typeof data !== "object" || (data as Record<string,unknown>).outcome !== "unchanged") return;
  const { ts: _ts, ...record } = parsed;
  // Only collapse exactly equal no-op audit records apart from their time.
  // Changes, failures, different sources and intervening events keep their rows.
  return JSON.stringify(record);
}

function consecutiveEntries(rows: AuditTimelineRow[]): AuditTimelineRow[][] {
  const groups: AuditTimelineRow[][] = [];
  for (const row of rows) {
    const previous = groups.at(-1);
    const key = unchangedEntryKey(row);
    if (key && previous && unchangedEntryKey(previous[0]) === key) previous.push(row);
    else groups.push([row]);
  }
  return groups;
}

function Timeline({ id }: { id: string }) {
  const [limit, setLimit] = useState(DEFAULT_WINDOW);
  const query = useQuery({
    queryKey: ["org", "audit-timeline", id, limit],
    queryFn: async () => {
      try { return await fetchLeadAuditLog(id, { before: 0, limit }); }
      catch (error) {
        // The per-assistant audit endpoint returns exactly not_found when
        // its file hasn't been created. Other failures remain explicit.
        if (error instanceof ApiError && error.status === 404 && error.code === "not_found") return { entries:[], total:0, nextCursor:null };
        throw error;
      }
    },
    retry: false,
    placeholderData: previous => previous,
  });
  const rows = mergeAuditTimelineEntries({ [id]: query.data }, {}, limit);
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const day = dayLabel(row.tsMs);
    const group = grouped.get(day) ?? [];
    group.push(row);
    grouped.set(day, group);
  }
  return <div className="assistant-activity-timeline">
    <AssistantWakeNow id={id} history />
    {query.isPending && <p role="status" className="org-muted">Loading activity…</p>}
    {query.isError && <p role="alert">Activity could not be loaded. {rows.length > 0 && "Showing the last loaded entries. "}<button type="button" className="btn-outline" onClick={() => void query.refetch()}>Try again</button></p>}
    {!query.isPending && !query.isError && rows.length === 0 && <p className="org-muted">No recorded activity yet.</p>}
    {[...grouped].map(([day, entries]) => <section key={day} className="assistant-activity-day" aria-label={day}>
      <h3>{day}</h3>
      {consecutiveEntries(entries).map(records => {
        const [row] = records;
        const event = eventDescription(row.entry);
        return <article key={`${row.index}:${blockDigest(row.entry.raw)}`} className="assistant-timeline-item" data-testid="assistant-history-event">
          <time dateTime={row.tsMs === null ? undefined : new Date(row.tsMs).toISOString()}>{row.tsMs === null ? "Unknown time" : new Date(row.tsMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</time>
          <div>
            <h4>{event.title}</h4>
            {event.summary && event.summary.replace(/[.!?]$/, "") !== event.title && <p>{event.summary}</p>}
            {event.cause && <p>{event.cause}</p>}
            {event.status && <p>Result: {event.status}{records.length > 1 && <span className="org-meta"> · {records.length} identical entries</span>}</p>}
            {event.next && <p className="org-meta">{event.next}</p>}
            <details className="assistant-timeline-details"><summary><ChevronRight size={14} aria-hidden="true" /> Details</summary>
              <pre>{records.map(record => record.entry.parsed ? JSON.stringify(record.entry.parsed, null, 2) : record.entry.raw).join("\n\n")}</pre>
            </details>
          </div>
        </article>;
      })}
    </section>)}
    {query.data && query.data.total > rows.length && (limit < MAX_WINDOW
      ? <button type="button" className="btn-outline" disabled={query.isFetching} onClick={() => setLimit(current => Math.min(MAX_WINDOW, current + 50))}>{query.isFetching ? "Loading…" : "Load more activity"}</button>
      : <p className="org-meta">Showing the newest {rows.length} of {query.data.total} entries.</p>)}
    <button type="button" className="btn-outline assistant-activity-refresh" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={15} aria-hidden="true" /> Refresh activity</button>
  </div>;
}

type ActivityFilter = "timeline" | "messages" | "outputs";

export function AssistantActivityHistory({ view, onClose }: { view: AssistantPageView; onClose: () => void }) {
  const [filter, setFilter] = useState<ActivityFilter>("timeline");
  return <OrgViewerDialog open onOpenChange={open => { if (!open) onClose(); }} testId="assistant-activity-dialog" closeTestId="assistant-activity-close"
    title="Activity history" subtitle={view.name} size="h-[85vh] w-[min(900px,94vw,var(--safe-w))]" surfaceClassName="assistant-activity-dialog">
    <div className="assistant-activity-controls">
      <SegmentedControl label="Activity type" value={filter} onChange={setFilter} options={[
        { value: "timeline", label: "Timeline" }, { value: "messages", label: "Messages" }, { value: "outputs", label: "Outputs" },
      ]} />
    </div>
    <div className="assistant-activity-scroll">
      {filter === "timeline" && <Timeline id={view.id} />}
      {filter === "messages" && <AssistantMessages id={view.id} history />}
      {filter === "outputs" && <AssistantFinished view={view} />}
    </div>
    <div className="assistant-activity-footer"><button type="button" className="btn-outline" onClick={onClose}>Back to assistant</button><Link className="org-meta" to="/inbox">View Inbox</Link></div>
  </OrgViewerDialog>;
}
