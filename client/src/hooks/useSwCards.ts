/*
 * useSwCards.ts — the board's read-only Shipwright 2.0 cards, fetched apart
 * from the task list so that list, its cache and every other consumer stay as
 * they are. Nothing is fetched while no project is set to 2.0.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { ExternalTask } from "../lib/externalApi";
import { listSwCards } from "../lib/swBoard";
import { useProjects } from "./useProjects";

const NONE: ExternalTask[] = [];

/** The stored tasks followed by the cards of the 2.0 projects. */
export function useWithSwCards(stored: ExternalTask[] | undefined): ExternalTask[] {
  const { data: projects } = useProjects();
  const enabled = projects?.some((p) => p.settings?.shipwrightVersion === "2.0") ?? false;
  const { data: cards = NONE } = useQuery({
    queryKey: ["external-tasks-sw-cards"],
    queryFn: listSwCards,
    enabled,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
  return useMemo(() => {
    const tasks = stored ?? NONE;
    return enabled && cards.length > 0 ? [...tasks, ...cards] : tasks;
  }, [stored, cards, enabled]);
}
