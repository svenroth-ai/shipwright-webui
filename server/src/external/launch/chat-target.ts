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
import type { ExternalTask, SdkSessionsStore } from "../../core/sdk-sessions-store.js";
import { chatLaunchFacts, startChatFromServer, type ChatLaunchFacts } from "../../chat/chat-registry.js";
import type { ServerStartResult } from "../../chat/chat-server-start.js";
import { ChatRefusal } from "../../chat/chat-types.js";
import { withLiveSession } from "../_shared/helpers.js";
import type { LaunchBranchResult } from "./_helpers.js";

/** The launch route's seam to the chat engine; tests replace it, the default reads the installed engine. */
export interface LaunchChatPort {
  facts(task: ExternalTask): Promise<ChatLaunchFacts | null>;
  start(taskId: string, text: string | undefined): Promise<ServerStartResult>;
}

export const registryChatPort: LaunchChatPort = { facts: chatLaunchFacts, start: startChatFromServer };

/** Everything E-1 decides before the launch is resolved; the rest (claim, reproducibility) is checked once it is. */
export async function chatIsCandidate(port: LaunchChatPort, task: ExternalTask, dryRun: boolean): Promise<boolean> {
  if (dryRun) return false;
  const facts = await port.facts(task);
  return facts !== null && facts.chatSelected && !facts.ineligible && !facts.terminalBusy;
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
  let warning: string | undefined;
  try {
    if (Object.keys(rest).length > 0) {
      store.patch(task.taskId, rest);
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
