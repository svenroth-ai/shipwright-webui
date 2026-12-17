/*
 * MissionPrStatus - the live status pill (Open / Merged / Closed / Draft) next
 * to a pull request link on the Mission tab (FR-01.04, restored by
 * iterate-2026-12-17-lost-controls; it used to sit on the transcript's PR card,
 * which the Mission redesign left unmounted). The state is read live from
 * GET /api/external/pr-status through `usePrStatus`; when it cannot be
 * determined (gh missing, offline, error, `unknown`) nothing renders and the
 * link still works. The label and colour come from a FIXED table keyed by the
 * four known states - the server's string is never interpolated.
 *
 * Same look as the delivery pill beside it (`.mc-pill`, text always present,
 * never colour alone). It is always shown when known: the host's own pill is the
 * state RECORDED from the run, this one is the LIVE state, and the two may differ.
 */
import { usePrStatus } from "../../../hooks/usePrStatus";
import { isGithubPullUrl, type PrState } from "../../../lib/prStatusApi";

type KnownState = Exclude<PrState, "unknown">;

const PILL: Record<KnownState, { label: string; status: "ok" | "warn" | "err" | "none" }> = {
  open: { label: "Open", status: "warn" },
  merged: { label: "Merged", status: "ok" },
  closed: { label: "Closed", status: "err" },
  draft: { label: "Draft", status: "none" },
};

function LivePill({ prUrl }: { prUrl: string }) {
  const { data, isError } = usePrStatus(prUrl);
  // React Query keeps the last good data when a refetch fails: a failed lookup must not leave an old pill standing.
  const state = isError ? undefined : data?.state;
  if (!state || !Object.prototype.hasOwnProperty.call(PILL, state)) return null;
  const pill = PILL[state as KnownState];
  return (
    <span
      className="mc-pill mc-pr-status"
      data-status={pill.status}
      data-testid={`mission-pr-status-${state}`}
      aria-label={`Pull request status on GitHub: ${pill.label}`}
    >
      {pill.label}
    </span>
  );
}

export function MissionPrStatus({ prUrl }: { prUrl: string | null | undefined }) {
  if (!isGithubPullUrl(prUrl)) return null;
  return <LivePill prUrl={prUrl} />;
}
