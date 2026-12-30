/*
 * useTriageTaskLinks — the Fix-now task each triage item already has
 * (iterate-2026-11-09-triage-fixnow-task). Shares the all-projects task list
 * query with the Board (same key, so one fetch); only the page-level caller
 * polls, the per-card callers just read the cache.
 */

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { listTasks, type ExternalTask } from "../lib/externalApi";
import { buildTaskLinks } from "../lib/triageTaskLinks";
import { listSwLinkedCards } from "../lib/swBoard";
import { useProjects } from "./useProjects";

const POLL_MS = 5_000;
const NONE: ExternalTask[] = [];

export function useTriageTaskLinks(poll = false): Map<string, ExternalTask> {
  const q = useQuery<ExternalTask[], Error>({
    queryKey: ["external-tasks", null] as const,
    queryFn: () => listTasks({ projectId: null }),
    refetchInterval: poll ? POLL_MS : false,
    refetchIntervalInBackground: false,
    // Card-level readers must not refetch the whole list on every mount; the
    // polling page owns freshness (a cold cache still fetches once).
    refetchOnMount: poll,
  });
  // A 2.0 change is no stored task: those started by "Fix now" are asked for apart. The server
  // reads only the projects that have such a link, so polling costs nothing without one.
  const { data: projects } = useProjects();
  const sw = useQuery<ExternalTask[], Error>({
    queryKey: ["external-tasks-sw-linked"],
    queryFn: listSwLinkedCards,
    enabled: (projects ?? []).some((p) => p.settings?.shipwrightVersion === "2.0"),
    refetchInterval: poll ? POLL_MS : false,
    refetchIntervalInBackground: false,
    refetchOnMount: poll,
  });
  return useMemo(() => buildTaskLinks([...(q.data ?? NONE), ...(sw.data ?? NONE)]), [q.data, sw.data]);
}
