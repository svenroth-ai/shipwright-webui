/*
 * useSwFreshness.ts — which Shipwright 2.0 projects still show a result no read
 * of this server has confirmed. A page of one project asks only when that project
 * is 2.0, a page of all only when some project is. When a read has succeeded, the
 * query that shows it and does not poll fast is fetched again, for that project only.
 */
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { EXTERNAL_API, httpJson } from "../lib/externalApi";
import { useProjects } from "./useProjects";

export interface SwFreshness {
  /** Project ids, per kind of result still served unconfirmed. */
  status: string[];
  documents: string[];
  catalogue: string[];
  grade: string[];
}

const KEPT_POLL_MS = 2_000;
/** Catches a server restarted under an open page. */
const IDLE_POLL_MS = 15_000;
/** The query that shows each kind of result. */
const QUERIES = {
  status: (id: string) => ["triage", "items", id],
  catalogue: (id: string) => ["shipslog-docs", id],
  grade: (id: string) => ["compliance", id],
} as const;

export function useSwFreshness(projectId?: string | null): SwFreshness | undefined {
  const { data: projects } = useProjects();
  const queryClient = useQueryClient();
  const enabled = (projects ?? []).some(
    (p) => p.settings?.shipwrightVersion === "2.0" && (!projectId || p.id === projectId),
  );
  const { data } = useQuery({
    queryKey: ["sw-freshness"],
    queryFn: () => httpJson<SwFreshness>(`${EXTERNAL_API}/sw-freshness`),
    enabled,
    refetchInterval: (query) => {
      const d = query.state.data;
      return d && [d.status, d.documents, d.catalogue, d.grade].some((ids) => ids?.length)
        ? KEPT_POLL_MS
        : IDLE_POLL_MS;
    },
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  const before = useRef<SwFreshness | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    for (const kind of Object.keys(QUERIES) as (keyof typeof QUERIES)[]) {
      for (const id of before.current?.[kind] ?? []) {
        if (!data[kind]?.includes(id)) void queryClient.invalidateQueries({ queryKey: QUERIES[kind](id) });
      }
    }
    before.current = data;
  }, [data, queryClient]);
  return enabled ? data : undefined;
}
