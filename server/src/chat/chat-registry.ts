/*
 * chat-registry.ts — the one handle the rest of the server uses to ask "does a
 * chat run for this task?" and to end one (FR-01.86, E-5, E-12).
 *
 * The launch, fork, start-in-terminal, assistant-work and task lifecycle routes
 * must not import the manager (and its process machinery); they ask this small
 * module. The wiring installs the manager once at boot; before that, and in
 * every test that does not install one, nobody is busy and ending is a no-op.
 */
import type { Context, MiddlewareHandler } from "hono";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import type { ServerStartResult } from "./chat-server-start.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatEndReason } from "./chat-types.js";

export interface ChatRuntimeProbe {
  /** True from the start of a chat start until the child's exit event (E-6). */
  isLive(taskId: string): boolean;
  /** End the task's chat, tell its clients why; never throws. */
  endTask(taskId: string, reason: ChatEndReason): void;
  /** The chat's session of a task, for what the Info panel reads of it. */
  sessionOf?(taskId: string): Pick<ChatSession, "items" | "driver"> | undefined;
  /** The task's client changed: drop an idle chat made for the old one. */
  dropStale?(taskId: string): void;
  /** Remove the deleted task's picture folder. */
  removeTaskPictures?(task: ExternalTask): Promise<void>;
  /** End every chat (the setting was switched away from chat). */
  endAll?(reason: ChatEndReason): void;
  /** The setting "Remote Control for every chat" was saved: every chat follows it (R-1 to R-3). */
  remoteSettingSaved?(on: boolean): void;
  /** The setting "Default model" was saved: open chats that have not chosen or started take it. */
  defaultModelSaved?(): Promise<void>;
  /** The launch route's view of the chat (unit 3, E-1): the setting, the task kinds the chat never runs, a terminal beside it. */
  launchFacts?(task: ExternalTask): Promise<ChatLaunchFacts>;
  /** What the view switch of a task (unit 4) needs to know about the chat side. */
  viewFacts?(task: ExternalTask): Promise<ChatViewFacts>;
  /** Why a shell must not be created for this task for a chat reason (chat live, handover running, shown as a chat), else null; reads the setting fresh. */
  createRefusal?(task: ExternalTask): Promise<string | null>;
  /** The synchronous answer to "is a turn running or a request open" for one task (the view switch re-reads it right before ending a chat). */
  answerOpenNow?(taskId: string): boolean;
  /** The operator route guard of this server (same policy and audit as the chat guard), for routes that are not chat routes. */
  operatorGuard?: MiddlewareHandler;
  /** Whether this HTTP request may start a chat: the chat guard's own origin verdict (review round 3). */
  originAllows?(c: Context): Promise<boolean>;
  /** Starts the chat of a task and sends the start text into a fresh conversation (E-6); throws `ChatRefusal`. */
  startFromServer?(taskId: string, text: string | undefined): Promise<ServerStartResult>;
}

/** What the chat engine says about a task, for the switch. */
export interface ChatViewFacts {
  /** Settings `taskView` is "chat". */
  settingChat: boolean;
  /** The refusal code when the chat never runs this task (assistant_task, codex_task), else null. */
  ineligible: string | null;
  /** The chat's status is running (or starting) or a permission, question or plan request is open. */
  answerOpen: boolean;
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

/** The task's chat session (live or ended), or undefined. */
export function chatSessionOf(taskId: string): Pick<ChatSession, "items" | "driver"> | undefined {
  return installed?.sessionOf?.(taskId);
}

/** The 409 code the one-writer rule answers with, or null when no chat runs for the task. */
export function chatSessionRefusal(taskId: string): "chat_session_running" | null {
  return installed?.isLive(taskId) === true ? "chat_session_running" : null;
}

/** An edit changed the task's client: its page reconnects to a chat of the new one. Never throws. */
export function chatClientChanged(taskId: string): void {
  try {
    installed?.dropStale?.(taskId);
  } catch {
    /* the launch itself still refuses a mismatch */
  }
}

/** Close, delete, backlog and the project-delete cascade end the task's chat (E-12). */
export function endChatForTask(taskId: string, reason: ChatEndReason): void {
  try {
    installed?.endTask(taskId, reason);
  } catch {
    /* a failed chat teardown never blocks the task operation */
  }
}

/** The task DELETE removes its picture folder (not a close); a failure never blocks the delete. */
export async function removeChatPictures(task: ExternalTask | undefined): Promise<void> {
  try {
    if (task) await installed?.removeTaskPictures?.(task);
  } catch {
    /* best-effort */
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

/** The chat side of a view switch; null when no chat engine is installed. */
export async function chatViewFacts(task: ExternalTask): Promise<ChatViewFacts | null> {
  try {
    return (await installed?.viewFacts?.(task)) ?? null;
  } catch {
    return null; // an unreadable setting never blocks the way out to the terminal
  }
}

/** The chat reason a shell must not be created for the task (R-16), else null; null when no chat engine is installed. */
export async function chatCreateRefusal(task: ExternalTask): Promise<string | null> {
  try {
    return (await installed?.createRefusal?.(task)) ?? null;
  } catch {
    return null;
  }
}

/** Synchronous "a turn runs or a request is open" for one task; false when no chat engine is installed. */
export function chatAnswerOpenNow(taskId: string): boolean {
  try {
    return installed?.answerOpenNow?.(taskId) === true;
  } catch {
    return false;
  }
}

/** The operator route guard for routes outside `/api/chat/*`; refuses (503) when no chat engine is installed, never passes unguarded. */
export const chatOperatorGuard: MiddlewareHandler = async (c, next) => {
  if (!installed?.operatorGuard) return c.json({ error: "operator_route_unavailable" }, 503);
  return installed.operatorGuard(c, next);
};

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

/** The settings route saved another `defaultModel`. Does nothing without a chat engine; never blocks or fails the save. */
export function chatDefaultModelSaved(): void {
  try {
    installed?.defaultModelSaved?.().catch(() => undefined);
  } catch {
    /* a failed refresh of open chats never blocks saving a setting */
  }
}

/** The settings route saved `chatRemoteControl`: every chat follows. Does nothing without a chat engine; never throws (R-2). */
export function chatRemoteSettingSaved(on: boolean): void {
  try {
    installed?.remoteSettingSaved?.(on);
  } catch {
    /* a failed Remote Control switch never blocks saving a setting */
  }
}
