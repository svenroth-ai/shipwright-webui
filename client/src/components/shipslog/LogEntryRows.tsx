/*
 * The rows of the Ship's-Log logbook. One grid with fixed columns (date, kind,
 * title, FR, gates, commit, chevron): every row renders every cell, empty ones
 * included, so the columns line up (styles/ships-log-logbook.css, FR-01.38).
 *
 * A run with no joined task is a <div>, never a dead router push; gate outcomes
 * appear only when the run data reports them (they are derived, never invented).
 */

import { ChevronRight } from "lucide-react";

import { staggerStyle } from "../../lib/motion";
import { reviewTypeLabel } from "../../lib/missionArtifacts";
import { sessionBadgeLabel } from "../../lib/sessionStateLabel";
import type { RunDataJoin, RunGates } from "../../lib/runDataApi";
import type { ExternalTask } from "../../lib/externalApi";

const GATES: Array<[keyof Pick<RunGates, "review" | "test" | "security">, string]> = [
  ["review", "Review"],
  ["test", "Tests"],
  ["security", "Security"],
];

/** The verdicts behind a 2.0 change's Review lamp, for its tooltip; nothing for a run that names none. */
function reviewDetail(reviews: RunGates["reviews"]): string {
  if (!reviews) return "";
  if (reviews.length === 0) return " (no reviews recorded)";
  const each = reviews.map((r) => `${r.reviewType ? reviewTypeLabel(r.reviewType) : r.step}: ${r.verdict}`);
  return ` (${each.join(", ")})`;
}

/** ISO ts → "Jul 12"; "—" when absent/unparseable. */
function fmtDate(ts: string | null): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function intentOf(run: RunDataJoin): string {
  return run.intent || run.changeType || "change";
}

/** Best available timestamp for ordering a session most-recent-first. */
export function sessionTs(t: ExternalTask): string | null {
  return t.launchedAt ?? t.firstJsonlObservedAt ?? t.createdAt ?? null;
}

export function SessionEntry({ task, onOpen, index }: { task: ExternalTask; onOpen: () => void; index: number }) {
  // A20: rows stagger-fade in from a visible resting state (reduced motion shows
  // every entry, final, immediately).
  return (
    <button
      type="button"
      className="logentry lb-row lb-row--session motion-stagger-item"
      style={staggerStyle(index)}
      data-testid={`shipslog-session-${task.taskId}`}
      data-clickable="true"
      onClick={onOpen}
    >
      <span className="lb-date">{fmtDate(sessionTs(task))}</span>
      <span className="lb-kind">
        <span className="lb-chip lb-chip--plain sw-session-state" data-state={task.state}>
          <span className="sw-session-word">{sessionBadgeLabel(task.state)}</span>
        </span>
      </span>
      <span className="lb-title">{task.title || task.taskId}</span>
      <span className="lb-chev">
        <ChevronRight size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

export function LogEntry({ run, onOpen, index }: { run: RunDataJoin; onOpen?: () => void; index: number }) {
  const frs = run.affectedFrs ?? [];
  const commit = (run.commit ?? "").slice(0, 7);
  const clickable = Boolean(onOpen);

  const body = (
    <>
      <span className="lb-date">{fmtDate(run.ts)}</span>
      <span className="lb-kind">
        <span className="lb-chip" data-intent={intentOf(run)} title={intentOf(run)}>
          {intentOf(run)}
        </span>
      </span>
      <span className="lb-title">{run.summary || run.runId}</span>
      <span className="lb-fr">
        {frs.length > 0 && (
          <span className="lb-pill" title={frs.join(", ")}>
            {frs[0]}
            {frs.length > 1 ? ` +${frs.length - 1}` : ""}
          </span>
        )}
      </span>
      <span className="lb-gates" data-testid={run.gates ? `shipslog-gates-${run.runId}` : undefined}>
        {run.gates &&
          GATES.map(([key, label]) => {
            const state = `${run.gates![key]}${key === "review" ? reviewDetail(run.gates!.reviews) : ""}`;
            return (
              <span key={key} className="lb-gate" data-state={run.gates![key]} title={`${key}: ${state}`}>
                <i aria-hidden="true" />
                {label}
                <span className="sr-only">: {state}</span>
              </span>
            );
          })}
      </span>
      <span className="lb-commit">{commit}</span>
      <span className="lb-chev">{clickable && <ChevronRight size={16} aria-hidden="true" />}</span>
    </>
  );

  const shared = {
    className: "logentry lb-row motion-stagger-item",
    // A20: entries stagger-fade in; the row rests visible, only the entrance waits.
    style: staggerStyle(index),
    "data-testid": `shipslog-entry-${run.runId}`,
  };
  if (clickable) {
    return (
      <button type="button" {...shared} data-clickable="true" onClick={onOpen}>
        {body}
      </button>
    );
  }
  // AC3 — a run with no joined task is NOT a dead click.
  return (
    <div {...shared} data-clickable="false" title="No Mission linked to this run yet">
      {body}
    </div>
  );
}
