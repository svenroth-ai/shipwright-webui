/*
 * useCampaignReadiness — the scheduler's ready/blocked verdict for ONE campaign.
 *
 * Deliberately separate from `useCampaigns` (3 s poll): the server-side command
 * may run `git fetch origin`. An opened campaign (or an open launch dialog)
 * polls every 20 s. A closed campaign line asks only when the campaign has
 * dependencies, and then `idle`: once, every 5 minutes after that, and not on
 * window focus or reconnect. The server also caches + coalesces.
 */

import { useQuery } from "@tanstack/react-query";

import {
  campaignReadinessKey,
  fetchCampaignReadiness,
  READINESS_API_POLL_MS,
  READINESS_IDLE_POLL_MS,
  type CampaignReadiness,
} from "../lib/campaignReadinessApi";

export function useCampaignReadiness(
  projectId: string | null | undefined,
  slug: string,
  opts: { enabled?: boolean; idle?: boolean } = {},
) {
  const every = opts.idle ? READINESS_IDLE_POLL_MS : READINESS_API_POLL_MS;
  return useQuery<CampaignReadiness>({
    queryKey: campaignReadinessKey(projectId ?? "", slug),
    queryFn: () => fetchCampaignReadiness(projectId as string, slug),
    enabled: Boolean(projectId) && (opts.enabled ?? true),
    refetchInterval: every,
    refetchOnWindowFocus: !opts.idle,
    refetchOnReconnect: !opts.idle,
    refetchIntervalInBackground: false,
    staleTime: every / 2,
    retry: false,
  });
}
