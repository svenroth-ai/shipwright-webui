/*
 * external/launch/chat-target.ts - where a launch goes: the terminal (the command
 * strings, as ever) or the chat (the server starts it and sends the start text as
 * the first message) (FR-01.86, unit 3, E-1, E-2, E-7, E-8, E-9).
 *
 * ONE rule, on the server, so a caller that knows nothing about the chat (a board
 * card, the wizard, a campaign button) cannot leave a task "Awaiting launch" with
 * nothing running. The chat is chosen only when Settings `taskView` is `chat`, the
 * task is one the chat runs, no terminal exists, the launch is not a dry run and
 * not claim-authorized, and the resolved launch can be reproduced as a chat start.
 */
import type { Context } from "hono";
import { sameRealFolder } from "./same-folder.js";
import { launchMarkPatch } from "./launch-mark.js";
import { loadActionsForProjectRecord } from "../../core/project-actions-loader.js";
import { templateIsChatReproducible } from "../../core/action-start-text.js";
import type { ExternalRouteProjectView } from "../_shared/helpers.js";
import type { ExternalTask, SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { chatLaunchFacts, chatOriginAllows, startChatFromServer, type ChatLaunchFacts } from "../../chat/chat-registry.js";
import type { ServerStartResult } from "../../chat/chat-server-start.js";
import { ChatRefusal } from "../../chat/chat-types.js";
import { withLiveSession } from "../_shared/helpers.js";
import type { LaunchBranchResult } from "./_helpers.js";

/** The launch route's seam to the chat engine; tests replace it, the default reads the installed engine. */
export interface LaunchChatPort {
  facts(task: ExternalTask): Promise<ChatLaunchFacts | null>;
  start(taskId: string, text: string | undefined): Promise<ServerStartResult>;
  /** The chat guard's verdict on the request (cross-site, no Origin, any-origin policy: false). */
  originAllows(c: Context): Promise<boolean>;
}

export const registryChatPort: LaunchChatPort = { facts: chatLaunchFacts, start: startChatFromServer, originAllows: chatOriginAllows };

/** Everything E-1 decides before the launch is resolved; the rest (claim, reproducibility) is checked once it is. */
export async function chatIsCandidate(port: LaunchChatPort, task: ExternalTask, dryRun: boolean, request?: Context): Promise<boolean> {
  if (dryRun) return false;
  const facts = await port.facts(task);
  if (!(facts !== null && facts.chatSelected && !facts.ineligible && !facts.terminalBusy)) return false;
  // A launch spawns a process, so it must pass the chat's own origin check; the prewarm (no request) only asks whether a chat is meant.
  return request === undefined || (await port.originAllows(request));
}

/**
 * The terminal prewarm has no request body, so it can only know the task's STORED action: when that action's template is not the shape
 * the chat reproduces, a launch of the task goes to the terminal and the prewarm is allowed. A launch intent that arrives only with the
 * request (campaign, master run, phase task) cannot be known here; for those the prewarm of a chat-selected task stays refused.
 */
export async function chatRefusesPrewarm(
  port: LaunchChatPort,
  task: ExternalTask,
  getProjectById: ((id: string) => ExternalRouteProjectView | undefined) | undefined,
): Promise<boolean> {
  if (!(await chatIsCandidate(port, task, false))) return false;
  const project = task.actionId ? getProjectById?.(task.projectId) : undefined;
  const template = project ? loadActionsForProjectRecord(project).actions.actions.find((a) => a.id === task.actionId)?.command_template : undefined;
  // A launch of such a task goes to the terminal when its template is not reproducible or its folder is not the project folder.
  return !(template && (!templateIsChatReproducible(template) || !sameRealFolder(project!.path, task.cwd)));
}

type Resolved = Extract<LaunchBranchResult, { commands: unknown }>;

export interface ChatLaunchOutcome {
  status: 200 | 409;
  body: Record<string, unknown>;
}

/** Starts the chat for a resolved launch and answers like the terminal path would, minus any command. */
export async function runChatLaunch(args: {
  port: LaunchChatPort;
  store: SdkSessionsStore;
  ptyManager: { get(taskId: string): unknown };
  task: ExternalTask;
  branch: Resolved;
  taskUpdate: Partial<ExternalTask>;
}): Promise<ChatLaunchOutcome> {
  const { port, store, ptyManager, task, branch } = args;
  let started: boolean;
  try {
    started = (await port.start(task.taskId, branch.start?.text)).started;
  } catch (err) {
    // A refusal changes nothing: no state, no fields, nothing running (E-7).
    if (err instanceof ChatRefusal) return { status: 409, body: { error: err.code, detail: err.message } };
    console.warn(`[launch] chat start failed for task ${task.taskId}: ${(err as Error).message}`);
    return { status: 409, body: { error: "spawn_failed", detail: "the chat could not be started" } };
  }
  // The engine's launched mark owns `state` and `launchedAt`; the branch's other fields (action, phase, run, ...) are written here.
  const { state: _state, launchedAt: _launchedAt, ...rest } = args.taskUpdate;
  // A failed launch that now runs in the chat leaves its failure state the way a terminal retry does; the watcher then moves it on once the transcript appears.
  const priorState = store.get(task.taskId)?.state;
  const recovered = started && (priorState === "launch_failed" || priorState === "jsonl_missing") ? launchMarkPatch() : {};
  const write = { ...rest, ...recovered };
  let warning: string | undefined;
  try {
    if (Object.keys(write).length > 0) {
      store.patch(task.taskId, write);
      await store.persist();
    }
  } catch (err) {
    // The chat is running: never an error status after a spawn (E-8).
    console.warn(`[launch] task ${task.taskId}: chat started, but the task row was not saved: ${(err as Error).message}`);
    warning = "The chat started, but the task could not be saved completely.";
  }
  const current = store.get(task.taskId) ?? task;
  return { status: 200, body: { target: "chat", task: withLiveSession(current, ptyManager), started, ...(warning ? { warning } : {}) } };
}
