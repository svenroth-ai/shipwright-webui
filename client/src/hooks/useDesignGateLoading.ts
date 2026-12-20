/*
 * useDesignGateLoading - true while the design-gate answer of this task's project is still on its
 * way (FR-01.86, R-11). Same query and the same enabled rule as useMissionState, so React Query
 * shares the one request and the two can never disagree about whether it runs.
 */
import type { ExternalTask } from "../lib/externalApi";
import { useDesignGate } from "./useDesignGate";
import { designGateEnabled } from "./useMissionState";

export function useDesignGateLoading(task: ExternalTask | null | undefined): boolean {
  return useDesignGate(task?.projectId ?? null, designGateEnabled(task)).isLoading;
}
