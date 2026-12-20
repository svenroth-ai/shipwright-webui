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
import { answerOpenIn } from "./chat-room.js";
import { settingAllowsChat, taskIsChat } from "./task-view.js";

export function launchFactsOf(deps: ChatDeps, setting: () => Promise<"terminal" | "chat" | undefined>) {
  return async (task: ExternalTask): Promise<ChatLaunchFacts> => ({
    chatSelected: taskIsChat(await setting(), task), // the effective view of THIS task (unit 4)
    ineligible: chatIneligibility(task, deps.classifyAssistant) !== null,
    terminalBusy: deps.pty.has(task.taskId) || deps.pty.stoppingSince(task.taskId) !== null,
  });
}

/** A turn runs (or is starting) or a permission, question or plan request is open - read synchronously, never cached. */
export function answerOpenOf(manager: Pick<ChatManager, "sessionOf">, taskId: string): boolean {
  const session = manager.sessionOf(taskId);
  return session !== undefined && answerOpenIn(session); // the one definition lives in chat-room.ts (the room pick uses it too)
}

/** Why a live, resting chat must end now: its task is gone (`task_closed`) or the chat may no longer run it (`task_taken`); null otherwise. Reads the row fresh; an error propagates, so nothing ends. */
export async function takenReasonOf(deps: ChatDeps, taskId: string): Promise<"task_taken" | "task_closed" | null> {
  const task = (await deps.refreshTask?.(taskId)) ?? deps.getTask(taskId);
  if (!task) return "task_closed";
  return chatIneligibility(task, deps.classifyAssistant) ? "task_taken" : null;
}

/** The setting, why the chat never runs the task, and whether an answer is running or a request is open. */
export function viewFactsOf(manager: Pick<ChatManager, "sessionOf">, deps: ChatDeps, setting: () => Promise<"terminal" | "chat" | undefined>) {
  return async (task: ExternalTask): Promise<ChatViewFacts> => {
    return {
      settingChat: settingAllowsChat(await setting()),
      ineligible: chatIneligibility(task, deps.classifyAssistant)?.code ?? null,
      answerOpen: answerOpenOf(manager, task.taskId),
    };
  };
}

/**
 * The terminal upgrade's question: why may no shell be created for this task (chat live, handover, shown as a chat), else null. The
 * setting is read afresh so the verdict is current; when that read fails the verdict is still answered from the last known setting, so a
 * chat reason never falls into the replay-only clean close (R-16c).
 */
export function createRefusalOf(setting: () => Promise<unknown>, gateVerdict: (taskId: string) => string | null) {
  return async (task: { taskId: string }): Promise<string | null> => {
    await setting().catch(() => undefined);
    return gateVerdict(task.taskId);
  };
}
