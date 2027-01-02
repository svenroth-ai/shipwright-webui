/*
 * task-view.ts — the ONE place that decides whether a task is shown and run as a chat
 * (FR-01.86, unit 4, R-7).
 *
 * The global setting `taskView` says chat or terminal for every task; a task can carry
 * `view: "terminal"` to leave the chat on its own. Nobody else compares the setting with "chat":
 * a meta-test (server/src/test/task-view-readers.test.ts) fails when another server file does.
 */

import { isCodextender } from "./codex-mode.js";

/** Whether the global setting allows chats at all (task-independent). */
export function settingAllowsChat(setting: "terminal" | "chat" | undefined): boolean {
  return setting === "chat";
}

/** The effective view of a task: chat iff the setting is chat and the task has not been switched to the terminal. */
export function taskViewOf(setting: "terminal" | "chat" | undefined, task: { view?: "terminal" } | undefined): "chat" | "terminal" {
  return settingAllowsChat(setting) && task?.view !== "terminal" ? "chat" : "terminal";
}

/** `taskViewOf(...) === "chat"` as a boolean, for readers that only need the yes/no. */
export function taskIsChat(setting: "terminal" | "chat" | undefined, task: { view?: "terminal" } | undefined): boolean {
  return taskViewOf(setting, task) === "chat";
}

/** True when this task itself was switched to the terminal (the stored `view` field), whatever the setting says. */
export function taskOverridesToTerminal(task: { view?: "terminal" } | undefined): boolean {
  return task?.view === "terminal";
}

/**
 * Whether the task can run as a chat at all. A verbatim mirror of the client's `taskCanRunAsChat` (client/src/lib/taskViewMode.ts):
 * not Codextender, no claim token, not claimed by an assistant, not a lead task, not an assistant's session. Drift guard: test/task-view-shown-mirror.test.ts.
 */
export function taskCanRunAsChat(task: { runtime?: string; codexIntegrationMode?: string; threadId?: string; claimToken?: unknown; claimedBy?: unknown; leadTaskKind?: unknown; assistantSession?: unknown }): boolean {
  if (isCodextender(task) || task.claimToken) return false;
  return task.claimedBy === undefined && task.leadTaskKind === undefined && task.assistantSession === undefined;
}

/**
 * "This task is shown as a chat": the setting is chat, the task has not been switched to the terminal and it can run as a chat.
 * A verbatim mirror of the client's `taskUsesChat`. The pty create gate refuses to CREATE a shell for such a task (R-16).
 */
export function taskShownAsChat(
  setting: "terminal" | "chat" | undefined,
  task: { view?: "terminal"; runtime?: string; codexIntegrationMode?: string; claimToken?: unknown; claimedBy?: unknown; leadTaskKind?: unknown; assistantSession?: unknown } | undefined,
): boolean {
  return task !== undefined && settingAllowsChat(setting) && taskCanRunAsChat(task) && task.view !== "terminal";
}

let lastSetting: "terminal" | "chat" | undefined;
/** The last `taskView` setting any reader saw (the settings route and every chat read note it): the synchronous view the pty create gate needs. */
export function noteTaskViewSetting(setting: "terminal" | "chat" | undefined): void {
  lastSetting = setting;
}
export function lastKnownTaskViewSetting(): "terminal" | "chat" | undefined {
  return lastSetting;
}
