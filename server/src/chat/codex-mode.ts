/*
 * codex-mode.ts — which mechanism a Codex task runs on before (and after) a launch stamped it (FR-01.86).
 * The one resolution for the Launch route, the chat and every reader of the view: the stamp, else "light" for a
 * task that has a Codex thread, else the live setting.
 */
type Mode = "light" | "codextender";
interface CodexTask { runtime?: string; codexIntegrationMode?: string; threadId?: string }

let lastMode: Mode | undefined;

/** The setting as any reader last saw it (the settings route and every chat read note it). */
export function noteCodexMode(mode: Mode | undefined): void {
  lastMode = mode;
}

/** The task's stamp, else the setting. A task that has a Codex thread is native whatever the setting says. */
export const codexModeOf = (task: CodexTask, live: Mode | undefined): Mode | undefined =>
  task.codexIntegrationMode as Mode | undefined ?? (task.threadId ? "light" : live);

export function isCodextender(task: CodexTask): boolean {
  return task.runtime === "codex" && codexModeOf(task, lastMode) === "codextender";
}
