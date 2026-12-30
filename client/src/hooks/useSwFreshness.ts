/*
 * useSwFreshness.ts — which Shipwright 2.0 projects still show what the server
 * kept before its start. Nothing is asked while no project is set to 2.0. When a
 * project's first read has ended, the lists that do not poll fast are fetched again.
 */
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { EXTERNAL_API, httpJson } from "../lib/externalApi";
import { useProjects } from "./useProjects";

export interface SwFreshness {
  status: string[];
  documents: string[];
}

const KEPT_POLL_MS = 2_000;
/** Catches a server restarted under an open page. */
const IDLE_POLL_MS = 15_000;
const REFETCH = ["shipslog-docs", "compliance", "triage"];

export function useSwFreshness(): SwFreshness | undefined {
  const { data: projects } = useProjects();
  const queryClient = useQueryClient();
  const enabled = (projects ?? []).some((p) => p.settings?.shipwrightVersion === "2.0");
  const { data } = useQuery({
    queryKey: ["sw-freshness"],
    queryFn: () => httpJson<SwFreshness>(`${EXTERNAL_API}/sw-freshness`),
    enabled,
    refetchInterval: (query) => {
      const d = query.state.data;
      return d?.status?.length || d?.documents?.length ? KEPT_POLL_MS : IDLE_POLL_MS;
    },
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  const before = useRef(0);
  const kept = (data?.status?.length ?? 0) + (data?.documents?.length ?? 0);
  useEffect(() => {
    if (kept < before.current) for (const key of REFETCH) void queryClient.invalidateQueries({ queryKey: [key] });
    before.current = kept;
  }, [kept, queryClient]);
  return enabled ? data : undefined;
}
