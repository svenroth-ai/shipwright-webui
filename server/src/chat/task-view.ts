/*
 * task-view.ts — the ONE place that decides whether a task is shown and run as a chat
 * (FR-01.86, unit 4, R-7).
 *
 * The global setting `taskView` says chat or terminal for every task; a task can carry
 * `view: "terminal"` to leave the chat on its own. Nobody else compares the setting with "chat":
 * a meta-test (server/src/test/task-view-readers.test.ts) fails when another server file does.
 */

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
