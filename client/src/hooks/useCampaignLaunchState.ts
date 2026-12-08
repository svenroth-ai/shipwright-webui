/*
 * useCampaignLaunchState — what the scheduler says about launching a campaign's
 * steps, in the words the card and the closed strip share (FR-01.33/36): the
 * verdict, whether the "next" launch is the fallback, and the notice for a
 * launch that is not checked against the dependency graph.
 */
import { unitFor, type CampaignReadiness } from "../lib/campaignReadinessApi";
import { hasVerdict, readinessBanner, uncheckedLaunchNotice } from "../lib/campaignReadinessCopy";
import type { Campaign } from "../lib/campaignsApi";
import { useCampaignReadiness } from "./useCampaignReadiness";

export function useCampaignLaunchState(
  campaign: Campaign,
  projectId: string | undefined,
  enabled: boolean,
  { idle = false }: { idle?: boolean } = {},
) {
  // The server may `git fetch`, so the caller says when an answer is needed.
  const query = useCampaignReadiness(projectId, campaign.slug, { enabled, idle });
  // A failed refetch keeps the previous answer on screen (`data` survives an
  // error); say so instead of presenting it as current. No answer at all after an
  // error is an unavailable scheduler, not silence.
  const stale = query.isError && query.data !== undefined;
  const readiness: CampaignReadiness | undefined =
    query.data ?? (query.isError ? { status: "failed", reason: "the readiness check couldn't be reached" } : undefined);
  const verdict = hasVerdict(readiness);
  // A campaign-level gate (unsupported strategy / finalized) makes EVERY unit
  // not-ready without any dependency being at fault — keep the hand-launch of the
  // next step (the server does not refuse on such a gate either).
  const gated = verdict && (!readiness.report.supported || readiness.report.finalized);
  // The step "Launch next" would start has no row in the scheduler's report
  // (added after the loop began): no per-unit button can exist for it either.
  const nextUnreported = verdict && !!campaign.nextPending && !unitFor(readiness.report, campaign.nextPending.id);
  const unchecked = uncheckedLaunchNotice(readiness, stale);
  const fallbackNotice = verdict
    ? nextUnreported
      ? "Readiness not checked — the scheduler doesn't know this step yet, so this launch is not verified against the dependency graph."
      : gated
        ? "Readiness not checked — the scheduler can't schedule this campaign, so this launch is not verified against the dependency graph."
        : null
    : query.isLoading
      ? "Readiness not checked yet — the scheduler's answer is still loading, so this launch is not verified against the dependency graph."
      : unchecked;
  return {
    readiness,
    /** True: no per-unit buttons; the next-pending step is launched by hand. */
    useNext: !verdict || gated || nextUnreported,
    unchecked,
    fallbackNotice,
    banner: readinessBanner(readiness, stale),
    refetch: () => void query.refetch(),
  };
}
