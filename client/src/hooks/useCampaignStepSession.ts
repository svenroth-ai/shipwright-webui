/*
 * useCampaignStepSession — whether a campaign step already has a session. A step
 * launch creates a task titled "<slug> · <stepId>" in the project; while such a
 * task is live, the step is opened instead of launched a second time.
 */
import type { ExternalTask } from "../lib/externalApi";
import { useExternalTasks } from "./useExternalTasks";

export const campaignStepTitle = (slug: string, stepId: string) => `${slug} · ${stepId}`;

export interface StepSession {
  /** The live session of this step, if any. */
  openTaskId: string | null;
  /** A session of this step was closed or finished. */
  closed: boolean;
}

export function stepSession(tasks: ExternalTask[], projectId: string | undefined, slug: string, stepId: string): StepSession {
  const title = campaignStepTitle(slug, stepId);
  const own = projectId ? tasks.filter((t) => t.projectId === projectId && t.title === title) : [];
  const finished = (t: ExternalTask) => t.state === "done" || t.boardColumn === "done";
  // a draft or a failed launch never started a session: launching stays offered
  const live = own.find((t) => !finished(t) && t.state !== "draft" && t.state !== "launch_failed");
  return { openTaskId: live?.taskId ?? null, closed: own.some(finished) };
}

export function useCampaignStepSessions(projectId: string | undefined, slug: string): (stepId: string) => StepSession {
  const { data: tasks = [] } = useExternalTasks();
  return (stepId) => stepSession(tasks, projectId, slug, stepId);
}
