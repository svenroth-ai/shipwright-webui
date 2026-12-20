/*
 * chat-facts.ts - what the rest of the server asks the chat engine about ONE task (FR-01.86):
 * the launch route's view (unit 3, E-1) and the view switch's view (unit 4). Built here so the wiring
 * stays small and a test can run the same functions against a harness.
 */
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { chatIneligibility } from "./chat-checks.js";
import type { ChatDeps } from "./chat-deps.js";
import type { ChatManager } from "./chat-manager.js";
import type { ChatLaunchFacts, ChatViewFacts } from "./chat-registry.js";
import { settingAllowsChat, taskIsChat } from "./task-view.js";

export function launchFactsOf(deps: ChatDeps, setting: () => Promise<"terminal" | "chat" | undefined>) {
  return async (task: ExternalTask): Promise<ChatLaunchFacts> => ({
    chatSelected: taskIsChat(await setting(), task), // the effective view of THIS task (unit 4)
    ineligible: chatIneligibility(task, deps.classifyAssistant) !== null,
    terminalBusy: deps.pty.has(task.taskId) || deps.pty.stoppingSince(task.taskId) !== null,
  });
}

/** The setting, why the chat never runs the task, and whether an answer is running or a request is open. */
export function viewFactsOf(manager: Pick<ChatManager, "sessionOf">, deps: ChatDeps, setting: () => Promise<"terminal" | "chat" | undefined>) {
  return async (task: ExternalTask): Promise<ChatViewFacts> => {
    const session = manager.sessionOf(task.taskId);
    const status = session?.meta().status;
    return {
      settingChat: settingAllowsChat(await setting()),
      ineligible: chatIneligibility(task, deps.classifyAssistant)?.code ?? null,
      answerOpen: session !== undefined && (status === "running" || status === "starting" || session.hasPending()),
    };
  };
}
