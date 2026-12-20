/*
 * useDesignGateLoading - true while the design-gate answer of this task's project is still on its
 * way (FR-01.86, R-11). Same query as useMissionState, so React Query shares the one request.
 */
import type { ExternalTask } from "../lib/externalApi";
import { useDesignGate } from "./useDesignGate";

export function useDesignGateLoading(task: ExternalTask | null | undefined): boolean {
  const enabled = task ? task.state !== "done" : false;
  return useDesignGate(task?.projectId ?? null, enabled).isLoading;
}
