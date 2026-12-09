/*
 * campaignStepLaunches — the app-wide record of campaign step launches. The
 * closed campaign line and the opened card carry separate buttons, a dialog can
 * be closed while its launch runs, and collapsing the lane remounts them: all
 * share ONE launch per step, show it as running, and keep its failure.
 */
import { useSyncExternalStore } from "react";

import type { LaunchCampaignResult } from "./useLaunchCampaign";

type Failed = Extract<LaunchCampaignResult, { ok: false }>;

const running = new Map<string, Promise<LaunchCampaignResult>>();
const failures = new Map<string, Failed>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const campaignStepKey = (projectId: string, slug: string, stepId: string) => `${projectId}:${slug}:${stepId}`;

/** Starts the launch, or joins the one already running for this step. */
export function shareStepLaunch(
  key: string,
  start: () => Promise<LaunchCampaignResult>,
): Promise<LaunchCampaignResult> {
  const current = running.get(key);
  if (current) return current;
  failures.delete(key);
  const launch = start()
    .then((result) => {
      if (!result.ok) failures.set(key, result);
      return result;
    })
    .finally(() => {
      running.delete(key);
      emit();
    });
  running.set(key, launch);
  emit();
  return launch;
}

export function clearStepFailure(key: string): void {
  if (failures.delete(key)) emit();
}

export function useStepLaunching(key: string): boolean {
  return useSyncExternalStore(subscribe, () => running.has(key));
}

export function useStepFailure(key: string): Failed | null {
  return useSyncExternalStore(subscribe, () => failures.get(key) ?? null);
}

/** Tests only: the record is module state. */
export function resetStepLaunches(): void {
  running.clear();
  failures.clear();
  emit();
}
