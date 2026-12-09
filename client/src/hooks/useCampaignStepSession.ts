/*
 * useCampaignStepSession — whether a campaign step already has a session. A step
 * launch creates a task titled "<slug> · <stepId>" in the project; while such a
 * task is live, the step is opened instead of launched a second time.
 * The title is the only link: renaming the step's task breaks it (a stored link
 * would need a new task field).
 */
import type { ExternalTask } from "../lib/externalApi";
import { useExternalTasks } from "./useExternalTasks";

export const campaignStepTitle = (slug: string, stepId: string) => `${slug} · ${stepId}`;

export interface StepSession {
  /** The live session of this step, if any. */
  openTaskId: string | null;
  /** A session of this step was closed or finished. */
  closed: boolean;
  /** The task list is loaded; until then nothing may be launched. */
  known: boolean;
}

export function stepSession(tasks: ExternalTask[], projectId: string | undefined, slug: string, stepId: string): Omit<StepSession, "known"> {
  const title = campaignStepTitle(slug, stepId);
  const own = projectId ? tasks.filter((t) => t.projectId === projectId && t.title === title) : [];
  // dragged to Done does not end a session; closing the task does
  const running = (t: ExternalTask) => t.state === "active" || t.state === "awaiting_external_start" || t.liveSession === true;
  const finished = (t: ExternalTask) => t.state === "done" || (t.boardColumn === "done" && !running(t));
  // a draft or a failed launch never started a session: launching stays offered
  const live = own.find((t) => !finished(t) && t.state !== "draft" && t.state !== "launch_failed");
  return { openTaskId: live?.taskId ?? null, closed: own.some(finished) };
}

export function useCampaignStepSessions(projectId: string | undefined, slug: string): (stepId: string) => StepSession {
  const { data, isError } = useExternalTasks();
  const known = data !== undefined && !isError;
  return (stepId) => ({ ...stepSession(data ?? [], projectId, slug, stepId), known });
}
