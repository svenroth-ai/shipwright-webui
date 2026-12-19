/*
 * chat-registry.ts — the one handle the rest of the server uses to ask "does a
 * chat run for this task?" and to end one (FR-01.86, E-5, E-12).
 *
 * The launch, fork, start-in-terminal, assistant-work and task lifecycle routes
 * must not import the manager (and its process machinery); they ask this small
 * module. The wiring installs the manager once at boot; before that, and in
 * every test that does not install one, nobody is busy and ending is a no-op.
 */
import type { ChatEndReason } from "./chat-types.js";

export interface ChatRuntimeProbe {
  /** True from the start of a chat start until the child's exit event (E-6). */
  isLive(taskId: string): boolean;
  /** End the task's chat, tell its clients why; never throws. */
  endTask(taskId: string, reason: ChatEndReason): void;
  /** End every chat (the setting was switched away from chat). */
  endAll?(reason: ChatEndReason): void;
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
