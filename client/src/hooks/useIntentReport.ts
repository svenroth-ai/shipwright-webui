/*
 * useIntentReport — TanStack Query wrapper for the Ship's-Log Intent view
 * (intent pyramid U9a). The report is rewritten between runs, not live, so the
 * slow Documents-panel cadence is ample. Pure observer: WebUI never writes it.
 * One query key shared by the Documents entry and the log-entry labels, so the
 * file is fetched once per interval.
 */

import { useQuery } from "@tanstack/react-query";

import { getIntentReport, type IntentReportResponse } from "../lib/intentReportApi";

/** 2 min, like the Documents panel it sits in. */
export const INTENT_REPORT_POLL_MS = 120_000;

export function useIntentReport(projectId: string | null | undefined) {
  return useQuery<IntentReportResponse>({
    queryKey: ["intent-report", projectId ?? "__none__"],
    queryFn: () => getIntentReport(projectId!),
    enabled: Boolean(projectId),
    refetchInterval: INTENT_REPORT_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: false,
  });
}
