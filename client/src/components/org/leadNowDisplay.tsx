/*
 * leadNowDisplay.tsx — pure display logic for `LeadCard`'s Now block and
 * header status badge (iterate spec FR-04.06 staleness display). Split out
 * of `LeadCard.tsx` to keep that file under the 300-line convention — same
 * rationale as `leadUsageDisplay.ts`.
 */
import type { CadenceUnresolvedReason, LeadNowState } from "../../lib/orgApi";
import { formatRelativeTime } from "../../lib/formatTime";

/**
 * Plain-language gloss for a cadence that couldn't be resolved (FR-04.06) —
 * "unknown" must never render as if it were a measured value.
 *
 * Since assistant-sessions WU B1 the cadence comes from the assistant's
 * `wake` in leadwright.json: `not_scheduled` is the ordinary case of an
 * assistant woken by an event, which has no cadence at all.
 */
export function cadenceUnresolvedReasonText(reason: CadenceUnresolvedReason | undefined): string {
  switch (reason) {
    case "invalid_cron":
      return "cadence schedule invalid";
    case "not_scheduled":
      return "woken by an event, not a schedule";
    case "leadwright_absent":
      return "Leadwright is not set up";
    case "leadwright_symlink":
    case "leadwright_invalid":
      return "Leadwright state unreadable";
    case "lead_not_found":
      return "assistant not found";
    default:
      return "cadence unresolved";
  }
}

export function NowLine({ now }: { now: LeadNowState }) {
  if (now.state === "running") {
    return (
      <div className="nowline" data-testid="lead-now-running">
        <span className="pulse" />
        Running
      </div>
    );
  }
  if (now.state === "resting") {
    if (now.lastRun.measured === false) {
      return (
        <div className="nowline idle" data-testid="lead-now-resting" data-staleness="unmeasured">
          <span className="pulse" />
          Resting — No runs recorded yet
        </div>
      );
    }
    const relative = `Last active ${formatRelativeTime(now.lastRun.lastRunAt)}`;
    if (now.lastRun.staleness === "stale") {
      // AC-1: reads as overdue, never as "Resting" — take the verdict from
      // the server's `staleness`, never recompute it client-side.
      return (
        <div className="nowline attn" data-testid="lead-now-resting" data-staleness="stale">
          <span className="pulse" />
          Overdue — {relative}
        </div>
      );
    }
    if (now.lastRun.staleness === "unknown") {
      // AC-2: a third state — never reads as fresh.
      return (
        <div className="nowline idle" data-testid="lead-now-resting" data-staleness="unknown">
          <span className="pulse" />
          {relative} — {cadenceUnresolvedReasonText(now.lastRun.cadenceUnresolvedReason)}
        </div>
      );
    }
    return (
      <div className="nowline idle" data-testid="lead-now-resting" data-staleness="fresh">
        <span className="pulse" />
        Resting — {relative}
      </div>
    );
  }
  if (now.state === "needs-attention") {
    return (
      <div className="nowline attn" data-testid="lead-now-attention">
        <span className="pulse" />
        Needs attention — duplicate session
      </div>
    );
  }
  return (
    <div className="nowline idle" data-testid="lead-now-unmeasured">
      <span className="pulse" />
      not measured
    </div>
  );
}

/**
 * The header's status badge is derived from the already-honest `now`
 * state — never a fabricated "active"/"paused" value (there is no
 * `paused` field in the strict org-chart projection to read one from, by
 * design; see the iterate spec's Design Notes).
 *
 * Code-review fix (low): this is a BINARY split, not a three-way mirror of
 * `NowLine`'s fresh/stale/unknown — `staleness === "stale"` reads
 * "overdue" (matching `NowLine`'s "Overdue"), and both `"fresh"` AND
 * `"unknown"` collapse to the same "resting" label here. That is
 * deliberate, not an oversight: the badge is a compact glance affordance
 * in the card header, and `NowLine` right below it is where the
 * `cadenceUnresolvedReason` detail actually lives (AC-2) — badging
 * "unknown" as a distinct third label would duplicate that detail in a
 * space too small to word it honestly, without adding any information
 * the line below doesn't already carry. The badge and the line never
 * *disagree* (an overdue lead is never badged "resting"); they just carry
 * different levels of detail.
 */
export function statusBadge(now: LeadNowState): { label: string; className: string } {
  if (now.state === "running") return { label: "running", className: "badge acc" };
  if (now.state === "needs-attention") return { label: "needs attention", className: "badge warn" };
  if (now.state === "resting") {
    if (now.lastRun.measured === true && now.lastRun.staleness === "stale") {
      return { label: "overdue", className: "badge warn" };
    }
    return { label: "resting", className: "badge" };
  }
  return { label: "not measured", className: "badge" };
}
