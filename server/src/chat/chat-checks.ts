/*
 * chat-checks.ts — the refusals of a chat start (FR-01.86, AC-8, AC-9, E-5, E-7,
 * E-9, E-16, E-17). Each is a `ChatRefusal` with a distinct code; nothing is
 * spawned when one fires. Re-evaluated on every start, never cached.
 */
import { SW_DRAFT_REFUSAL } from "../core/sw-draft.js";
import { realpathSync } from "node:fs";

import type { ExternalTask } from "../core/sdk-sessions-store.js";
import { PtyStrandedError } from "../terminal/pty-create-gate.js";
import type { CliChoice } from "./chat-cli.js";
import { driverFor } from "./chat-drivers.js";
import { isSwChatId, SW_LOOP_ONLY } from "./chat-sw.js";
import type { ChatDeps } from "./chat-deps.js";
import { sessionMayBeLiveElsewhere, type SessionFingerprint } from "./chat-live-elsewhere.js";
import { ChatRefusal, isChatMode } from "./chat-types.js";
import { isHandingOver } from "./handover-set.js";
import { settingAllowsChat, taskCanRunAsChat, taskViewOf } from "./task-view.js";

/** The cwd on disk, symlinks resolved, or null (E-16: trust is checked on the real path). */
export function realCwdOf(task: Pick<ExternalTask, "cwd">): string | null {
  if (!task.cwd || task.cwd.includes("\0")) return null;
  try {
    return realpathSync(task.cwd);
  } catch {
    return null;
  }
}

/**
 * Claude's folder trust guards Claude alone: its headless child reads the folder's settings, hooks and MCP servers without
 * asking. Codex decides trust itself (an untrusted folder's `.codex` configuration, hooks and rules stay switched off) and
 * the chat makes it ask before it acts, so a native Codex task needs none. Codextender drives `claude` and does.
 */
const needsClaudeTrust = (task: Pick<ExternalTask, "runtime" | "codexIntegrationMode">): boolean =>
  task.runtime !== "codex" || task.codexIntegrationMode === "codextender";

/** The checks that refuse the WebSocket UPGRADE itself (E-9): unknown task, unusable or untrusted folder. */
export function upgradeRefusal(deps: Pick<ChatDeps, "getTask" | "folderTrust">, taskId: string): ChatRefusal | null {
  const task = deps.getTask(taskId);
  if (!task) return new ChatRefusal("task_not_found");
  const cwd = realCwdOf(task);
  if (!cwd) return new ChatRefusal("task_cwd_unresolvable");
  // A 2.0 chat starts no client (checkStart), so reading it asks no trust of the working copy.
  if (isSwChatId(taskId) || !needsClaudeTrust(task)) return null;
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
  if (task.runtime === "codex" && task.codexIntegrationMode === "codextender") return new ChatRefusal("codex_task", "chat does not run Codextender tasks");
  if (!taskCanRunAsChat(task)) return new ChatRefusal("assistant_task", "this task belongs to an assistant; it starts only through its own route");
  if (classify(task).kind !== "not_assistant") return new ChatRefusal("assistant_task", "an assistant's task starts only through its own start route");
  return null;
}

/** Claude's program and its version verdict, for the assistant turns that are Claude's alone (managed-chat-turn.ts). */
export function checkedChatCli(deps: ChatDeps) {
  return driverFor().program(deps);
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
  if (isSwChatId(taskId)) throw new ChatRefusal("turn_running", SW_LOOP_ONLY);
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
  if (needsClaudeTrust(task) && !deps.folderTrust(cwd).trusted) throw new ChatRefusal("folder_not_trusted");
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
  const driver = driverFor(task, deps);
  // A new thread would leave behind what an earlier terminal launch began; a fork has no thread to copy.
  if (driver.client === "codex" && !task.threadId && (task.launchedAt || task.parentSessionUuid)) {
    throw new ChatRefusal("no_conversation", "The Codex conversation of this task is not known yet. Use the terminal for this task.");
  }
  const found = await driver.findConversation(deps, task);
  if (found && sessionMayBeLiveElsewhere(found, deps.now(), lastOwn)) {
    throw new ChatRefusal("session_maybe_live_elsewhere", "this session was written to a moment ago; it may be open in another terminal");
  }
  const {cli,unverified} = driver.program(deps);
  // The default model and mode of the settings are Claude's: none of them is ever sent to another client.
  const prefs = driver.client === "claude" ? await deps.chatDefaults?.() : undefined;
  const defaultMode = driver.client === "claude" ? prefs?.mode ?? await deps.chatDefaultMode?.().catch(() => undefined) : undefined;
  // E-12: a hand-edited settings file never reaches the argv unchecked.
  return { task, cwd, cli, ...(prefs?.model ? {defaultModel:prefs.model}:{}), sessionExists: found !== null, unverifiedCli: unverified, ...(isChatMode(defaultMode) ? { defaultMode } : {}) };
}
