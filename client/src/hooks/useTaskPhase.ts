/*
 * The phase pill of a task. In a 1.0 project an action of its own may be called
 * `new-campaign`: such a task is not a campaign planning session.
 */
import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";

import { apiFetch } from "../lib/api";
import type { ExternalTask } from "../lib/externalApi";
import { resolveTaskPhase } from "../lib/phaseStyle";
import { queryKeys } from "../lib/queryKeys";
import { isReadOnlyTask } from "../lib/swBoard";
import type { Project } from "../types";

/** Cards also render without a provider (nothing is asked then). */
const NO_CLIENT = new QueryClient();

export function useTaskPhase(task: ExternalTask) {
  const client = useContext(QueryClientContext);
  const { data } = useQuery(
    {
      queryKey: queryKeys.projects.all,
      queryFn: () => apiFetch<Project[]>("/projects"),
      enabled: client !== undefined && task.actionId === "new-campaign",
    },
    client ?? NO_CLIENT,
  );
  const project = Array.isArray(data) ? data.find((p) => p.id === task.projectId) : undefined;
  // A 2.0 change card has no phase; its name must not be read as one.
  if (isReadOnlyTask(task)) return null;
  return resolveTaskPhase(task, { campaignAction: !project || project.settings?.shipwrightVersion === "2.0" });
}
