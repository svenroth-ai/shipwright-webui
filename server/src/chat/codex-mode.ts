/*
 * codex-mode.ts — which mechanism a Codex task runs on before (and after) a launch stamped it (FR-01.86).
 * The Launch route resolves `task.codexIntegrationMode ?? live setting`; the chat and every reader of the
 * view must resolve it the same way, or a Codextender draft starts native Codex on its first typed message.
 */
type Mode = "light" | "codextender";
interface CodexTask { runtime?: string; codexIntegrationMode?: string; threadId?: string }

let lastMode: Mode | undefined;

/** The setting as any reader last saw it (the settings route and every chat read note it). */
export function noteCodexMode(mode: Mode | undefined): void {
  lastMode = mode;
}

/** The task's stamp, else the setting. A task that has a Codex thread is native whatever the setting says. */
export function isCodextender(task: CodexTask): boolean {
  if (task.runtime !== "codex") return false;
  return (task.codexIntegrationMode ?? (task.threadId ? "light" : lastMode)) === "codextender";
}
