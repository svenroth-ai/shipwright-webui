import { useMutation, useQueryClient } from "@tanstack/react-query";
import { forkTask, launchTask, type CopyCommandForms, type ExternalTask } from "../lib/externalApi";
import { launchRefusalTask, type LaunchResult } from "../lib/launchResult";

export function useLaunchTask() {
  const qc = useQueryClient();
  return useMutation<
    LaunchResult,
    Error,
    { taskId: string; resume?: boolean }
  >({
    mutationFn: ({ taskId, resume }) => launchTask(taskId, { resume }),
    onSuccess: ({ task }) => {
      qc.setQueryData(["external-task", task.taskId], task);
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
    },
    // view_not_saved (R-18): the task became a terminal task but the launch state was not saved: follow the stored task; the caller shows the text.
    onError: (err, { taskId }) => {
      const stored = launchRefusalTask(err);
      if (stored) qc.setQueryData(["external-task", taskId], stored);
    },
  });
}

export function useForkTask() {
  const qc = useQueryClient();
  return useMutation<
    { task: ExternalTask; commands: CopyCommandForms },
    Error,
    { taskId: string; title?: string }
  >({
    mutationFn: ({ taskId, title }) => forkTask(taskId, { title }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
    },
  });
}
