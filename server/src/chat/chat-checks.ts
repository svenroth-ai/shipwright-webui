/*
 * chat-checks.ts — the refusals of a chat start (FR-01.86, AC-8, AC-9, E-5, E-7,
 * E-9, E-16, E-17). Each is a `ChatRefusal` with a distinct code; nothing is
 * spawned when one fires. Re-evaluated on every start, never cached.
 */
import { SW_DRAFT_REFUSAL } from "../core/sw-draft.js";
import { realpathSync } from "node:fs";

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import { verdictOf, type CliChoice } from "./chat-cli.js";
import type { ChatDeps } from "./chat-deps.js";
import { ChatRefusal, isChatMode } from "./chat-types.js";
import { isHandingOver } from "./handover-set.js";
import { settingAllowsChat, taskCanRunAsChat, taskViewOf } from "./task-view.js";

/** E-7: a session JSONL touched this recently by someone else may be live in the user's own terminal. */
export const SESSION_BUSY_MS = 30_000;

/** The JSONL as it stood when our own chat child exited (E-7): a later start trusts the file only while it is unchanged. */
export interface SessionFingerprint { sizeBytes: number; mtimeMs: number }

/** E-7: the file was written a moment ago, and not by this server's own stopped child (`lastOwn`): another Claude may be writing it. */
export function sessionMayBeLiveElsewhere(found: SessionFingerprint, now: number, lastOwn: SessionFingerprint | null): boolean {
  return now - found.mtimeMs < SESSION_BUSY_MS && !(lastOwn !== null && found.sizeBytes === lastOwn.sizeBytes && found.mtimeMs === lastOwn.mtimeMs);
}

/** The cwd on disk, symlinks resolved, or null (E-16: trust is checked on the real path). */
export function realCwdOf(task: Pick<ExternalTask, "cwd">): string | null {
  if (!task.cwd || task.cwd.includes("\0")) return null;
  try {
    return realpathSync(task.cwd);
  } catch {
    return null;
  }
}

/** The checks that refuse the WebSocket UPGRADE itself (E-9): unknown task, unusable or untrusted folder. */
export function upgradeRefusal(deps: Pick<ChatDeps, "getTask" | "folderTrust">, taskId: string): ChatRefusal | null {
  const task = deps.getTask(taskId);
  if (!task) return new ChatRefusal("task_not_found");
  const cwd = realCwdOf(task);
  if (!cwd) return new ChatRefusal("task_cwd_unresolvable");
  const trust = deps.folderTrust(cwd);
  if (!trust.trusted) return new ChatRefusal("folder_not_trusted", trust.reason);
  return null;
}

/**
 * The tasks the chat never runs (claimed, Codex, an assistant's): the one definition, used by the start check
 * below, by the launch route's choice of target (E-1) and, through `taskCanRunAsChat`, by the pty create gate and the page, so
 * they cannot disagree. Any marked task (claimToken, claimedBy, leadTaskKind, assistantSession) is refused even when Leadwright's
 * state is absent or names no such assistant (R-19a): the page shows such a task as a terminal, so no chat child may start for it.
 */
export function chatIneligibility(task: ExternalTask, classify: ChatDeps["classifyAssistant"]): ChatRefusal | null {
  if (task.claimToken) return new ChatRefusal("assistant_task", "this task is claimed by an assistant; it starts only through its own route");
  if (task.runtime === "codex") return new ChatRefusal("codex_task", "chat does not run Codex tasks yet");
  if (!taskCanRunAsChat(task)) return new ChatRefusal("assistant_task", "this task belongs to an assistant; it starts only through its own route");
  if (classify(task).kind !== "not_assistant") return new ChatRefusal("assistant_task", "an assistant's task starts only through its own start route");
  return null;
}

export function checkedChatCli(deps: ChatDeps) {
  const cli = deps.resolveCli();
  if (!cli.ok) throw new ChatRefusal("cli_not_found", cli.reason);
  const verdict = verdictOf(cli);
  if (verdict.kind === "unsupported") throw new ChatRefusal("chat_cli_unsupported", verdict.reason);
  return {cli,verdict};
}

export interface StartPlan {
  task: ExternalTask;
  cwd: string;
  cli: Extract<CliChoice, { ok: true }>;
  sessionExists: boolean;
  /** Set when the installed CLI differs from the verified one and is not newer (E-17): a warning; a newer one says nothing. */
  unverifiedCli: string | null;
  /** Settings `chatDefaultMode` (E-12), or undefined; the mode chosen in the message field wins over it. */
  defaultModel?: string;
  defaultMode?: string;
}

/** Everything a start needs, or the first refusal. `lastOwn` is the JSONL's size and mtime when this server's own chat child of the task last exited. */
export async function checkStart(deps: ChatDeps, taskId: string, lastOwn: SessionFingerprint | null): Promise<StartPlan> {
  const refusal = upgradeRefusal(deps, taskId);
  if (refusal) throw refusal;
  if (isHandingOver(taskId)) throw new ChatRefusal("view_switching", "this task is being switched between chat and terminal");
  const setting = deps.isCreatorTask?.(taskId) ? "chat" : await deps.taskView().catch(() => undefined);
  if (!settingAllowsChat(setting)) throw new ChatRefusal("chat_disabled", "chat is switched off in the settings");
  // Like the launch route: the in-memory row can be stale, so a claim another process wrote to disk is read fresh (D-3).
  const task = (await deps.refreshTask?.(taskId).catch(() => undefined)) ?? deps.getTask(taskId);
  if (!task) throw new ChatRefusal("task_not_found");
  // A chat child would mark the draft launched, and `sw start` could never begin it.
  if (deps.isSwDraft?.(task)) throw new ChatRefusal("sw_draft", SW_DRAFT_REFUSAL);
  if (taskViewOf(setting, task) !== "chat") throw new ChatRefusal("task_view_terminal", "this task is switched to the terminal");
  const cwd = realCwdOf(task);
  if (!cwd) throw new ChatRefusal("task_cwd_unresolvable");
  if (!deps.folderTrust(cwd).trusted) throw new ChatRefusal("folder_not_trusted");
  const ineligible = chatIneligibility(task, deps.classifyAssistant);
  if (ineligible) throw ineligible;
  if (task.state === "done") throw new ChatRefusal("task_done", "a closed task has no chat; reopen it first");
  if (deps.pty.has(taskId) || deps.pty.stoppingSince(taskId) !== null) throw new ChatRefusal("terminal_session_running");
  try {
    await deps.pty.preflight(taskId);
  } catch (err) {
    if (err instanceof PtyStrandedError) throw new ChatRefusal("terminal_session_running", "a terminal of this task may still run in the terminal host");
    throw err;
  }
  const found = await deps.findSession(task.sessionUuid);
  if (found && sessionMayBeLiveElsewhere(found, deps.now(), lastOwn)) {
    throw new ChatRefusal("session_maybe_live_elsewhere", "this session was written to a moment ago; it may be open in another terminal");
  }
  const {cli,verdict} = checkedChatCli(deps);
  const prefs = await deps.chatDefaults?.();
  const defaultMode = prefs?.mode ?? await deps.chatDefaultMode?.().catch(() => undefined);
  // E-12: a hand-edited settings file never reaches the argv unchecked.
  return { task, cwd, cli, ...(prefs?.model ? {defaultModel:prefs.model}:{}), sessionExists: found !== null, unverifiedCli: verdict.kind === "unverified" ? verdict.raw : null, ...(isChatMode(defaultMode) ? { defaultMode } : {}) };
}
