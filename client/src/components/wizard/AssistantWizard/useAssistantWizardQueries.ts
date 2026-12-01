/*
 * useAssistantWizardQueries — the wizard's server calls as TanStack Query
 * hooks (assistant-sessions WU 9A). Every call into Leadwright's CLI exposes
 * its pending state (brief 4b: a CLI cold start on Windows is visible), and
 * none of them retries on its own: a refused or failed call is shown, the
 * operator decides to try again.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  fetchCreateAvailability,
  fetchSkillCheck,
  fetchSkillCheckTask,
  fetchWakeOptions,
  postCreateAssistant,
  postSkillCheckTask,
} from "../../../lib/assistantWizardApi";
import { ORG_CHART_QUERY_KEY } from "../../../hooks/useOrgChart";

/** How often a running intent task's result is asked for. */
export const CHECK_TASK_POLL_MS = 5_000;

export function useCreateAvailability(enabled: boolean) {
  return useQuery({
    queryKey: ["org", "assistants", "create-availability"],
    queryFn: fetchCreateAvailability,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

export function useWakeOptions() {
  return useQuery({ queryKey: ["org", "assistants", "wake-options"], queryFn: fetchWakeOptions, retry: false, staleTime: 30_000 });
}

export function useSkillCheck(target: string | null) {
  return useQuery({
    queryKey: ["org", "assistants", "skill-check", target],
    queryFn: () => fetchSkillCheck(target as string),
    enabled: target !== null,
    retry: false,
    staleTime: Infinity,
  });
}

/**
 * Creates the intent task. `onCreated` is the hook-level success handler, so
 * the task id is kept even when step 3 has unmounted before the reply came
 * (a per-call `mutate` callback is skipped then). Lives in the wizard root.
 */
export function useCreateCheckTask(onCreated: (taskId: string) => void) {
  return useMutation({ mutationFn: (skill: string) => postSkillCheckTask(skill), onSuccess: (r) => onCreated(r.taskId) });
}

/** Reads that may fail in a row before polling stops (the operator can still stop waiting). */
export const CHECK_TASK_MAX_FAILED_READS = 3;

/** Polling has given up: the last read failed and reads failed often enough. */
export function taskPollingStopped(isError: boolean, errorUpdateCount: number): boolean {
  return isError && errorUpdateCount >= CHECK_TASK_MAX_FAILED_READS;
}

/**
 * Polls the intent task until it is done or failed, or until reads failed
 * three times. A task that committed an upgrade to the skill makes the
 * synchronous check stale, so its query is refreshed.
 */
export function useCheckTaskResult(taskId: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["org", "assistants", "skill-check-task", taskId],
    queryFn: async () => {
      const result = await fetchSkillCheckTask(taskId as string);
      if (result.status === "done" && result.skillCommit) void queryClient.invalidateQueries({ queryKey: ["org", "assistants", "skill-check"] });
      return result;
    },
    enabled: taskId !== null,
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "done" || status === "failed") return false;
      return taskPollingStopped(query.state.status === "error", query.state.errorUpdateCount) ? false : CHECK_TASK_POLL_MS;
    },
  });
}

export function useCreateAssistant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, record }: { id: string; record: Record<string, unknown> }) => postCreateAssistant(id, record),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["org", "assistants"] });
    },
  });
}
