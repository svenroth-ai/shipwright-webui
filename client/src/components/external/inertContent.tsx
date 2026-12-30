/*
 * inertContent — text of a Shipwright 2.0 project is shown, never run: a Mermaid fence stays a code block, an
 * image becomes a link, nothing loads by itself. Mermaid and the browser both fetch whatever such a text names.
 * One context for every renderer; it is set where the project is known and never switched off further down.
 */
import { createContext, useContext, type ReactNode } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";

import { apiFetch } from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";
import type { Project } from "../../types";

export const InertContentContext = createContext(false);
export const useInertContent = () => useContext(InertContentContext);

const NO_CLIENT = new QueryClient();

/** True for a 2.0 project, under an inert parent, and while the project list is not there yet. */
export function useInertProject(projectId: string | undefined): boolean {
  const above = useInertContent();
  // The list `useProjects` keeps. Without a query client (a renderer on its own) no project can be known.
  const client = useContext(QueryClientContext);
  const { data, isPending } = useQuery(
    { queryKey: queryKeys.projects.all, queryFn: () => apiFetch<Project[]>("/projects"), enabled: Boolean(client) },
    client ?? NO_CLIENT,
  );
  if (above) return true;
  if (!client) return false;
  return isPending || (Array.isArray(data) && data.find((p) => p.id === projectId)?.settings?.shipwrightVersion === "2.0");
}

export function InertForProject({ projectId, children }: { projectId: string | undefined; children: ReactNode }) {
  return <InertContentContext.Provider value={useInertProject(projectId)}>{children}</InertContentContext.Provider>;
}
