/*
 * CampaignDagSteps — the campaign card's ordered steps, now as a dependency-graph
 * view: for every sub-iterate, which units it waits on (edges), whether the
 * scheduler says it is ready / blocked (and by what) / already in flight, and —
 * for a READY unit — a guided one-click Launch.
 *
 * It RENDERS the monorepo scheduler's verdict (`GET …/readiness`, contract
 * `loop-readiness-1.0`); it never derives readiness from the `dependsOn` edges,
 * because "ready" also depends on git ancestry against the batch base and on the
 * branch strategy, neither of which a display layer can see. With no verdict
 * (no autonomous run set up, or the scheduler unavailable) it degrades to the
 * previous behaviour: edges are shown, and the card-level "Launch next" button
 * stays the launch control (`showUnitLaunch` is false then).
 *
 * The autonomous / guided split: "Launch" here is GUIDED (a hand-run with you
 * present); the autonomous run stays a per-campaign action on the card.
 */

import { CheckCircle2, Circle, Lock, Play, Zap } from "lucide-react";
import { Link } from "react-router-dom";

import { useTaskStates } from "../../hooks/useTaskStates";
import { sessionBadgeLabel } from "../../lib/sessionStateLabel";
import { resolveTaskState } from "../../lib/taskStates";

import type { Campaign, CampaignStep } from "../../lib/campaignsApi";
import { blockerSentence } from "../../lib/campaignReadinessCopy";
import { unitFor, type CampaignReadiness, type UnitReadiness } from "../../lib/campaignReadinessApi";
import type { Project } from "../../types";
import { useCampaignStepSessions } from "../../hooks/useCampaignStepSession";
import { CampaignStepLaunchButton } from "./CampaignStepLaunchButton";

/** Loop-state statuses where an orchestrator/runner currently owns the unit. */
const IN_FLIGHT: ReadonlySet<string> = new Set(["in_progress", "claimed", "running", "built", "reviewed", "merging"]);

type Kind = "complete" | "in_progress" | "ready" | "waiting" | "next" | "other";

function StepIcon({ kind }: { kind: Kind }) {
  if (kind === "complete") {
    return <CheckCircle2 size={16} className="shrink-0 text-[var(--color-success-text,#16a34a)]" aria-label="complete" />;
  }
  if (kind === "in_progress") {
    return <Zap size={16} className="shrink-0 text-[var(--color-warning-text,#b45309)]" aria-label="in progress" />;
  }
  if (kind === "ready" || kind === "next") {
    return <Play size={16} className="shrink-0 text-[var(--ink)]" aria-label={kind === "ready" ? "ready" : "next pending"} />;
  }
  if (kind === "waiting") return <Lock size={16} className="shrink-0" aria-label="waiting" />;
  return <Circle size={16} className="shrink-0" aria-label="pending" />;
}

function kindOf(s: CampaignStep, unit: UnitReadiness | undefined, nextId: string | undefined): Kind {
  if (s.status === "complete" || unit?.state === "merged") return "complete";
  // A live (loop_state-derived) in_progress step beats the markers: actively running.
  if (s.status === "in_progress") return "in_progress";
  if (s.swState) return s.swState;
  if (unit) {
    if (unit.ready) return "ready";
    if (unit.state === "pending" && unit.blocked_by.length > 0) return "waiting";
    if (IN_FLIGHT.has(unit.state)) return "in_progress";
  }
  if (!unit && nextId && s.id === nextId) return "next";
  return "other";
}

/** A 2.0 step whose change exists reads what its board card reads: the task state, else the session state. */
function CardWord({ card }: { card: NonNullable<CampaignStep["card"]> }) {
  const { data: list } = useTaskStates();
  return <>{resolveTaskState(card.taskStateId, list)?.label ?? sessionBadgeLabel(card.state)}</>;
}

/** The state in words. Without a scheduler answer only the next step with
 *  nothing unfinished before it is called ready. */
function stateWord(s: CampaignStep, kind: Kind, depsDone: boolean): string {
  if (s.status === "failed") return "Failed";
  if (s.status === "escalated") return "Escalated";
  if (kind === "complete") return "Done";
  if (kind === "in_progress") return "Running";
  if (kind === "ready") return "Ready";
  if (kind === "waiting") return "Blocked";
  if (kind === "next") return depsDone ? "Ready" : "Next";
  return "Pending";
}

export function CampaignDagSteps({
  campaign,
  project,
  readiness,
  uncheckedNotice,
  nextLaunch = null,
}: {
  campaign: Campaign;
  project?: Project | null;
  readiness: CampaignReadiness | undefined;
  /** Passed to each per-unit launch dialog when the scheduler verdict is missing. */
  uncheckedNotice: string | null;
  /** Set when the next-pending step is launched by hand (no per-unit verdict). */
  nextLaunch?: { notice: string | null } | null;
}) {
  const report = readiness?.status === "report" ? readiness.report : null;
  const nextId = campaign.nextPending?.id;
  // Campaign-level gates (finalized / unsupported strategy) have no blocking unit:
  // they're stated once in the banner, not repeated on every row.
  const sessionOf = useCampaignStepSessions(project?.id, campaign.slug);
  const rowBlockers = (u: UnitReadiness) => u.blocked_by.filter((b) => b.id !== null);

  return (
    <ol className="flex flex-col gap-1" data-testid={`campaign-dag-${campaign.slug}`}>
      {campaign.steps.map((s) => {
        const unit = report ? unitFor(report, s.id) : undefined;
        const reported = kindOf(s, unit, nextId);
        // a step with a live task is running, whatever the campaign files say yet
        // A 2.0 campaign has no step sessions: only the export says what runs.
        const live = !campaign.readOnly && reported !== "complete" && Boolean(sessionOf(s.id).openTaskId);
        const kind: Kind = live ? "in_progress" : reported;
        const deps = s.dependsOn ?? [];
        const blockers = unit && kind === "waiting"
          ? rowBlockers(unit)
          : (s.waitsFor ?? []).map((id) => ({ id, reason: "not_merged", detail: "" }));
        const depsDone = deps.every((d) => campaign.steps.some((o) => o.id === d && o.status === "complete"));
        const launchHere = nextLaunch && s.id === nextId && kind !== "complete";
        // The scheduler's own state once a unit has left `pending` (running, built,
        // failed, held, …); a merged unit is already shown as complete.
        const flightState = unit && unit.state !== "pending" && unit.state !== "merged" ? unit.state : null;
        return (
          <li
            key={s.id}
            className="lane-step min-w-0"
            data-testid={`campaign-step-${s.id}`}
            data-step-status={s.status}
            data-next={kind === "next" || undefined}
            data-dag-kind={kind}
            data-unit-state={unit?.state}
          >
            <StepIcon kind={kind} />
            <span className="min-w-0 break-words font-mono text-[12px] text-[var(--muted)]">{s.id}</span>
            {s.taskId ? (
              <Link to={`/tasks/${s.taskId}`} className="min-w-0 truncate font-medium text-[var(--ink)] hover:underline">{s.title}</Link>
            ) : (
              <span className="min-w-0 truncate font-medium text-[var(--ink)]">{s.title}</span>
            )}
            <span
              className={!live && (s.status === "failed" || s.status === "escalated") ? "text-[var(--color-error,#dc2626)]" : "text-[var(--muted)]"}
              data-testid={kind === "ready" ? `campaign-unit-ready-${s.id}` : undefined}
            >
              {live ? "Running" : s.card ? <CardWord card={s.card} /> : stateWord(s, kind, depsDone)}
            </span>
            {flightState && (
              <span
                data-testid={`campaign-unit-state-${s.id}`}
                className={IN_FLIGHT.has(unit!.state) ? "text-[var(--color-warning-text,#b45309)]" : "text-[var(--color-error,#dc2626)]"}
              >
                {flightState}
              </span>
            )}
            {deps.length > 0 && (
              <span className="min-w-0 break-words text-[var(--muted)]" data-testid={`campaign-unit-deps-${s.id}`}>
                after <span className="font-mono">{deps.join(", ")}</span>
              </span>
            )}
            {!campaign.readOnly && (launchHere || kind === "ready" || live) && (
              <span className="ml-auto flex flex-col items-end">
                {launchHere ? (
                  <CampaignStepLaunchButton campaign={campaign} project={project} compact notice={nextLaunch.notice} />
                ) : (
                  <CampaignStepLaunchButton campaign={campaign} project={project} stepId={s.id} compact notice={uncheckedNotice} />
                )}
              </span>
            )}
            {s.note && (
              <span data-testid={`campaign-unit-note-${s.id}`} className="min-w-0 basis-full whitespace-pre-line break-words text-[var(--color-warning-text,#b45309)]">
                {s.note}
              </span>
            )}
            {blockers.map((b, i) => (
              <span key={`${b.id}-${b.reason}-${i}`} data-testid={`campaign-unit-blocker-${s.id}`} className="min-w-0 basis-full break-words text-[var(--color-warning-text,#b45309)]">
                {blockerSentence(b)}
              </span>
            ))}
          </li>
        );
      })}
    </ol>
  );
}
