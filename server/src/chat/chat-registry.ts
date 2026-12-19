/*
 * chat-registry.ts — the one handle the rest of the server uses to ask "does a
 * chat run for this task?" and to end one (FR-01.86, E-5, E-12).
 *
 * The launch, fork, start-in-terminal, assistant-work and task lifecycle routes
 * must not import the manager (and its process machinery); they ask this small
 * module. The wiring installs the manager once at boot; before that, and in
 * every test that does not install one, nobody is busy and ending is a no-op.
 */
import type { Context } from "hono";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import type { ServerStartResult } from "./chat-server-start.js";
import type { ChatEndReason } from "./chat-types.js";

export interface ChatRuntimeProbe {
  /** True from the start of a chat start until the child's exit event (E-6). */
  isLive(taskId: string): boolean;
  /** End the task's chat, tell its clients why; never throws. */
  endTask(taskId: string, reason: ChatEndReason): void;
  /** End every chat (the setting was switched away from chat). */
  endAll?(reason: ChatEndReason): void;
  /** The launch route's view of the chat (unit 3, E-1): the setting, the task kinds the chat never runs, a terminal beside it. */
  launchFacts?(task: ExternalTask): Promise<ChatLaunchFacts>;
  /** Whether this HTTP request may start a chat: the chat guard's own origin verdict (review round 3). */
  originAllows?(c: Context): Promise<boolean>;
  /** Starts the chat of a task and sends the start text into a fresh conversation (E-6); throws `ChatRefusal`. */
  startFromServer?(taskId: string, text: string | undefined): Promise<ServerStartResult>;
}

export interface ChatLaunchFacts {
  /** Settings `taskView` is "chat". */
  chatSelected: boolean;
  /** The task is one the chat never runs (claimed, Codex, an assistant's). */
  ineligible: boolean;
  /** A terminal exists for the task or is still stopping. */
  terminalBusy: boolean;
}

let installed: ChatRuntimeProbe | null = null;

export function installChatRuntime(probe: ChatRuntimeProbe | null): void {
  installed = probe;
}

/** The 409 code the one-writer rule answers with, or null when no chat runs for the task. */
export function chatSessionRefusal(taskId: string): "chat_session_running" | null {
  return installed?.isLive(taskId) === true ? "chat_session_running" : null;
}

/** Close, delete, backlog and the project-delete cascade end the task's chat (E-12). */
export function endChatForTask(taskId: string, reason: ChatEndReason): void {
  try {
    installed?.endTask(taskId, reason);
  } catch {
    /* a failed chat teardown never blocks the task operation */
  }
}

/** The `taskView` setting left "chat": every live chat ends (E-12). */
export function endAllChats(reason: ChatEndReason): void {
  try {
    installed?.endAll?.(reason);
  } catch {
    /* a failed chat teardown never blocks saving a setting */
  }
}

/** What the launch route needs to decide a target; null when no chat engine is installed (then the target is the terminal). */
export async function chatLaunchFacts(task: ExternalTask): Promise<ChatLaunchFacts | null> {
  try {
    return (await installed?.launchFacts?.(task)) ?? null;
  } catch {
    return null; // an unreadable setting never blocks a launch: the terminal path
  }
}

/** The chat guard's verdict on a request that could start a chat; false when no engine is installed. */
export async function chatOriginAllows(c: Context): Promise<boolean> {
  try {
    return (await installed?.originAllows?.(c)) === true;
  } catch {
    return false;
  }
}

/** The launch route's start of the chat; rejects with `ChatRefusal` when the chat cannot start. */
export async function startChatFromServer(taskId: string, text: string | undefined): Promise<ServerStartResult> {
  if (!installed?.startFromServer) throw new Error("chat engine is not installed");
  return installed.startFromServer(taskId, text);
}
