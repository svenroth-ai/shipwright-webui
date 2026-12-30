/*
 * A saved 2.0 draft ("Save to Backlog"): a task with the iterate action that
 * never started, in a project set to Shipwright 2.0. Its launch starts the change.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { apiFetch } from "../lib/api";
import type { ExternalTask } from "../lib/externalApi";
import { queryKeys } from "../lib/queryKeys";
import { startSwDraft, SwStartError } from "../lib/swStart";
import { isNeverStarted } from "../lib/taskEditability";
import type { Project } from "../types";

export function useIsSwDraft(task: ExternalTask): boolean {
  const candidate = task.actionId === "new-iterate" && isNeverStarted(task);
  const { data } = useQuery({
    queryKey: queryKeys.projects.all,
    queryFn: () => apiFetch<Project[]>("/projects"),
    enabled: candidate,
  });
  return candidate && Array.isArray(data) && data.find((p) => p.id === task.projectId)?.settings?.shipwrightVersion === "2.0";
}

export function useStartSwDraft(task: ExternalTask, onError: (message: string | null) => void) {
  const isDraft = useIsSwDraft(task);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);

  const start = async () => {
    if (starting) return;
    onError(null);
    setStarting(true);
    const open = (taskId: string) => {
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
      navigate(`/tasks/${taskId}`);
    };
    try {
      open((await startSwDraft(task.projectId, task.taskId)).taskId);
    } catch (err) {
      // The change may exist although its run stopped: its page says why.
      if (err instanceof SwStartError && err.taskId) open(err.taskId);
      else {
        onError(err instanceof Error ? err.message : String(err));
        // The change may have started while its draft stayed: the board reads again.
        void qc.invalidateQueries({ queryKey: ["external-tasks"] });
      }
    } finally {
      setStarting(false);
    }
  };
  return { isDraft, starting, start };
}
