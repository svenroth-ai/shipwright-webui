/*
 * useLaunchCampaign — open a TaskDetail terminal that auto-runs
 * `/shipwright-iterate --campaign <slug> --autonomous` (FR-01.34).
 *
 * Mirrors the create→launch→sessionStorage-handoff→navigate path that
 * `NewIssueModal`/`useNewIssueFormSubmit` use (ADR-068-A1): the handoff key
 * `webui:pending-auto-launch:<taskId>` is read by `TaskDetailPage` on mount,
 * inside its `LaunchCoordinatorProvider`, and dispatched into the embedded
 * terminal once it is writer + prompt-ready.
 *
 * The command itself is built ENTIRELY server-side from a validated slug
 * (`launchCampaignRun` → the launch campaign branch) — the client never
 * dictates the command (Architecture rule 1 / regression guard #19).
 *
 * The imperative `launchCampaign(args, deps)` is the testable core (no React);
 * the `useLaunchCampaign()` hook injects the real deps + query invalidation.
 */

import { useQueryClient } from "@tanstack/react-query";

import { createTask, type CopyCommandForms } from "../lib/externalApi";
import { launchCampaignRun } from "../lib/campaignsApi";
import { commandsOf, type LaunchAnswerLike } from "../lib/launchResult";

export interface LaunchCampaignArgs {
  project: { id: string; path: string };
  slug: string;
  /** Codextender-only choice (see useCampaignRuntime); undefined = server default. */
  runtime?: "claude" | "codex";
}

export type LaunchCampaignResult =
  | {
      ok: true;
      taskId: string;
      /** null = the server started the chat: there is no command (FR-01.86 unit 3). */
      commands: CopyCommandForms | null;
      /** false = the server launched without checking the scheduler's dependency
       *  graph (readiness unavailable / timed out) — fail-open, reported not hidden. */
      readinessChecked?: false;
    }
  | { ok: false; reason: "create_failed" | "launch_failed"; detail?: string };

export interface LaunchCampaignDeps {
  create: (args: {
    title: string;
    cwd: string;
    pluginDirs: string[];
    projectId: string;
    runtime?: "claude" | "codex";
  }) => Promise<{ taskId: string }>;
  launch: (
    taskId: string,
    slug: string,
  ) => Promise<LaunchAnswerLike>;
  /** Auto-launch channel; defaults to the sessionStorage handoff TaskDetailPage reads. */
  handoff?: (taskId: string, commands: CopyCommandForms) => void;
}

/** Default handoff — best-effort sessionStorage write (privacy mode → silently
 *  skipped; the TaskDetail header CTA is the manual fallback). */
function writePendingAutoLaunch(taskId: string, commands: CopyCommandForms): void {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(
      `webui:pending-auto-launch:${taskId}`,
      JSON.stringify({ commands, resume: false, ts: Date.now() }),
    );
  } catch {
    // sessionStorage disabled — auto-launch unavailable; task is still created
    // + launched server-side, so TaskDetail can relaunch manually.
  }
}

/**
 * Shared create→launch→handoff core (FR-01.34 + FR-01.36). The `title` and the
 * `performLaunch` thunk are the only differences between an autonomous campaign
 * run and a single-sub-iterate run, so both funnel through here. `performLaunch`
 * already closes over the slug (+ stepId) — the server is the command authority,
 * so this layer never touches the command string.
 */
export interface CampaignTaskLaunchArgs {
  project: { id: string; path: string };
  title: string;
  runtime?: "claude" | "codex";
  performLaunch: (taskId: string) => Promise<LaunchAnswerLike>;
}
export interface CampaignTaskLaunchDeps {
  create: LaunchCampaignDeps["create"];
  handoff?: LaunchCampaignDeps["handoff"];
}

export async function launchCampaignTask(
  args: CampaignTaskLaunchArgs,
  deps: CampaignTaskLaunchDeps,
): Promise<LaunchCampaignResult> {
  let taskId: string;
  try {
    const task = await deps.create({
      title: args.title,
      cwd: args.project.path,
      pluginDirs: [],
      projectId: args.project.id,
      ...(args.runtime ? { runtime: args.runtime } : {}),
    });
    taskId = task.taskId;
  } catch (err) {
    return {
      ok: false,
      reason: "create_failed",
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  let commands: CopyCommandForms | null;
  let readinessChecked: false | undefined;
  try {
    const result = await args.performLaunch(taskId);
    commands = commandsOf(result);
    readinessChecked = "readinessChecked" in result ? result.readinessChecked : undefined;
  } catch (err) {
    return {
      ok: false,
      reason: "launch_failed",
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  if (commands) (deps.handoff ?? writePendingAutoLaunch)(taskId, commands); // a chat answer: nothing to hand to a terminal
  return readinessChecked === false
    ? { ok: true, taskId, commands, readinessChecked }
    : { ok: true, taskId, commands };
}

export async function launchCampaign(
  args: LaunchCampaignArgs,
  deps: LaunchCampaignDeps,
): Promise<LaunchCampaignResult> {
  return launchCampaignTask(
    {
      project: args.project,
      title: `campaign: ${args.slug}`,
      runtime: args.runtime,
      performLaunch: (taskId) => deps.launch(taskId, args.slug),
    },
    { create: deps.create, handoff: deps.handoff },
  );
}

/** React hook — preferred form. Injects the real deps + invalidates task lists. */
export function useLaunchCampaign() {
  const qc = useQueryClient();
  return async function launchCampaignFromHook(
    args: LaunchCampaignArgs,
  ): Promise<LaunchCampaignResult> {
    const result = await launchCampaign(args, {
      create: createTask,
      launch: launchCampaignRun,
    });
    if (result.ok) {
      void qc.invalidateQueries({ queryKey: ["external-tasks"] });
    }
    return result;
  };
}
