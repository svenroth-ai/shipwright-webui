/*
 * useSwCards.ts — the board's read-only Shipwright 2.0 cards, fetched apart
 * from the task list so that list, its cache and every other consumer stay as
 * they are. Nothing is fetched while no project is set to 2.0.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { ExternalTask } from "../lib/externalApi";
import { listSwCards, swFetchFailedCard } from "../lib/swBoard";
import { useProjects } from "./useProjects";

const NONE: ExternalTask[] = [];

/**
 * The stored tasks followed by the cards of the 2.0 projects. `wanted` is false
 * where no card is shown or counted: asking makes the server read more often.
 */
export function useWithSwCards(stored: ExternalTask[] | undefined, wanted = true): ExternalTask[] {
  const { data: projects } = useProjects();
  const swIds = (projects ?? []).filter((p) => p.settings?.shipwrightVersion === "2.0").map((p) => p.id).join("\n");
  const enabled = wanted && swIds !== "";
  const { data: cards = NONE, error } = useQuery({
    queryKey: ["external-tasks-sw-cards"],
    queryFn: listSwCards,
    enabled,
    // Until a project's first read has ended its card says so: ask again every second.
    refetchInterval: (query) => ((query.state.data as { swPending?: boolean }[] | undefined)?.some((c) => c.swPending) ? 1_000 : 5_000),
    refetchIntervalInBackground: false,
  });
  return useMemo(() => {
    const tasks = stored ?? NONE;
    if (!enabled) return tasks;
    const failed = error ? swIds.split("\n").map((id) => swFetchFailedCard(id, error.message)) : NONE;
    return cards.length + failed.length > 0 ? [...tasks, ...failed, ...cards] : tasks;
  }, [stored, cards, error, enabled, swIds]);
}
