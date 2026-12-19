/*
 * chat-argv.ts — the argv array of a chat child (FR-01.86, E-1, E-2, E-20).
 *
 * `shell: false`, an argv array, no string is ever parsed by a shell. The
 * session/resume/fork, name, add-dir and plugin-dir rules come from the same
 * model the terminal's command strings use (core/launcher-argv.ts), so the two
 * cannot drift. `--permission-mode` is ALWAYS passed, so a `defaultMode` in the
 * user's settings can never decide it, and `bypassPermissions` is not a mode
 * this module can emit (the type has no such member).
 */
import { buildArgv, launchFlagTokens } from "../core/launcher-argv.js";
import { sessionName } from "../external/assistant-start/claude-launch.js";
import type { ChatMode } from "./chat-types.js";

export const CHAT_FIXED_FLAGS: readonly string[] = [
  "-p",
  "--input-format", "stream-json",
  "--output-format", "stream-json",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--permission-prompt-tool", "stdio",
];

export interface ChatArgvTask {
  sessionUuid: string;
  cwd: string;
  title: string;
  pluginDirs: string[];
  parentSessionUuid?: string;
}

export interface ChatArgvInput {
  task: ChatArgvTask;
  /** Whether `<uuid>.jsonl` exists (filename-first discovery): decides fresh versus resume. */
  sessionExists: boolean;
  mode: ChatMode;
  model?: string | null;
  /** Further folders the child may read: the task's pastes folder (E-20). */
  extraAddDirs?: string[];
}

export type ChatSessionPlan = "fresh" | "resume" | "fork";

/** E-2: an existing session resumes; a never-started fork task forks its parent; anything else starts fresh. */
export function planOf(task: ChatArgvTask, sessionExists: boolean): ChatSessionPlan {
  if (sessionExists) return "resume";
  return task.parentSessionUuid ? "fork" : "fresh";
}

export function buildChatArgv(input: ChatArgvInput): string[] {
  const { task } = input;
  const plan = planOf(task, input.sessionExists);
  const argv = buildArgv({
    sessionUuid: task.sessionUuid,
    cwd: task.cwd,
    resume: plan === "resume",
    fork: plan === "fork",
    ...(plan === "fork" ? { parentSessionUuid: task.parentSessionUuid } : {}),
    pluginDirs: task.pluginDirs,
    title: sessionName(task.title),
  });
  return [
    ...CHAT_FIXED_FLAGS,
    "--permission-mode", input.mode,
    ...(input.model ? ["--model", input.model] : []),
    ...launchFlagTokens(argv),
    ...(input.extraAddDirs ?? []).flatMap((d) => ["--add-dir", d]),
  ];
}
