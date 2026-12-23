/*
 * useAssistantWizardQueries — the wizard's server calls as TanStack Query
 * hooks (assistant-sessions WU 9A). Every call into Leadwright's CLI exposes
 * its pending state (brief 4b: a CLI cold start on Windows is visible), and
 * none of them retries on its own: a refused or failed call is shown, the
 * operator decides to try again.
 */
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  DAEMON_STATUS_QUERY_KEY,
  fetchCreateAvailability,
  fetchSkillCheck,
  fetchSkillCheckTask,
  fetchWakeOptions,
  postCreateAssistant,
  postSkillCheckTask,
  type CheckTaskCreatedView,
  type CheckTaskResultView,
} from "../../../lib/assistantWizardApi";
import { ApiError } from "../../../lib/externalApi";
import { ORG_CHART_QUERY_KEY } from "../../../hooks/useOrgChart";

/** How often a running intent task's result is asked for. */
export const CHECK_TASK_POLL_MS = 5_000;

export function useCreateAvailability(enabled: boolean, confirmOnMount = false) {
  return useQuery({
    queryKey: ["org", "assistants", "create-availability"],
    queryFn: fetchCreateAvailability,
    enabled,
    retry: false,
    refetchOnMount: confirmOnMount ? "always" : true,
    staleTime: 30_000,
  });
}

/**
 * `forId`: an existing assistant's wake Edit (WU 9B); without it, the new-assistant picker.
 * `enabled: false` reads nothing: a dialog without a wake picker spawns no `wake options` (WU 9B).
 */
export function useWakeOptions(forId?: string, enabled = true) {
  return useQuery({
    queryKey: ["org", "assistants", "wake-options", forId ?? null],
    queryFn: () => fetchWakeOptions(forId),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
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
export function useCreateCheckTask(onCreated: (created: CheckTaskCreatedView) => void) {
  return useMutation({ mutationFn: (skill: string) => postSkillCheckTask(skill), onSuccess: (r) => onCreated(r) });
}

/** Reads that may fail in a row before polling stops (the operator can still stop waiting). */
export const CHECK_TASK_MAX_FAILED_READS = 3;

/** Polling has given up: the last read failed, and so did the reads right before it (a good read resets the count). */
export function taskPollingStopped(isError: boolean, failedInARow: number): boolean {
  return isError && failedInARow >= CHECK_TASK_MAX_FAILED_READS;
}

/**
 * Polls the intent task until it is done or failed, or until reads failed
 * three times. A task that committed an upgrade to the skill makes the
 * synchronous check stale, so its query is refreshed.
 */
export function useCheckTaskResult(taskId: string | null) {
  const queryClient = useQueryClient();
  // TanStack's errorUpdateCount never resets, so the reads that failed in a row are counted here, PER TASK (WU 14C):
  // a task B must not stop after one failed read because a task A before it failed three times.
  const failed = useRef<{ taskId: string | null; count: number }>({ taskId, count: 0 });
  if (failed.current.taskId !== taskId) failed.current = { taskId, count: 0 };
  const counter = failed.current;
  const query = useQuery({
    queryKey: ["org", "assistants", "skill-check-task", taskId],
    queryFn: async () => {
      let result: CheckTaskResultView;
      try {
        result = await fetchSkillCheckTask(taskId as string);
      } catch (err) {
        counter.count += 1;
        throw err;
      }
      counter.count = 0;
      if (result.status === "done" && result.skillCommit) void queryClient.invalidateQueries({ queryKey: ["org", "assistants", "skill-check"] });
      return result;
    },
    enabled: taskId !== null,
    retry: false,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (status === "done" || status === "failed") return false;
      return taskPollingStopped(q.state.status === "error", counter.count) ? false : CHECK_TASK_POLL_MS;
    },
  });
  return { ...query, pollingStopped: taskPollingStopped(query.isError, counter.count) };
}

export function useCreateAssistant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, record, startDaemon, watcher }: { id: string; record: Record<string, unknown>; startDaemon?: boolean; watcher?: boolean }) => postCreateAssistant(id, record, startDaemon, watcher),
    onError: (err) => {
      const p = err instanceof ApiError ? err.payload : {};
      if (p.applied === true || p.outcomeUnknown === true) void queryClient.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY });
    },
    onSuccess: async ({ daemon }) => {
      // The pre-save status can still be in flight when the server accepts a start.
      await queryClient.cancelQueries({ queryKey: DAEMON_STATUS_QUERY_KEY, exact: true });
      if (daemon !== undefined) queryClient.setQueryData(DAEMON_STATUS_QUERY_KEY, daemon);
      void queryClient.invalidateQueries({ queryKey: DAEMON_STATUS_QUERY_KEY, exact: true });
      void queryClient.invalidateQueries({ queryKey: ORG_CHART_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["org", "assistants"] });
    },
  });
}
