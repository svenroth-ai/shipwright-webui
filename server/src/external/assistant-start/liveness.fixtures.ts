/*
 * liveness.fixtures.ts - the shared setup of liveness.test and its split-off parts (pure move, nothing edited).
 */
import type { AssistantSessionRecord } from "../../core/task-assistant-session.js";
import { isClaudeProgram } from "../../terminal/shell-kind.js";
import { ASSISTANT } from "./assistant-start.test-fixtures.js";
import { THIS_SERVER, assessLiveness } from "./session-run.js";

export const T0 = Date.parse("2026-12-01T10:00:00Z");
export const CLAUDE = "C:/bin/claude.exe";
export const record = (over: Partial<AssistantSessionRecord> = {}): AssistantSessionRecord => ({
  runId: "run-1",
  assistant: ASSISTANT,
  mode: "start",
  startedAt: new Date(T0).toISOString(),
  owner: { pid: THIS_SERVER.pid, instance: THIS_SERVER.instance },
  ...over,
});
export const started = { state: "awaiting_external_start" as const, launchedAt: new Date(T0).toISOString(), assistantSession: record() };
export const assess = (over: Partial<Parameters<typeof assessLiveness>[0]> = {}) =>
  assessLiveness({ row: started, ptyProgram: CLAUDE, isClaudeProgram, screen: "● Working…", transcriptExists: true, now: T0 + 1000, ...over });

export const PERMISSION_PROMPT = [
  "● Bash(printf x > .claude/settings.local.json)",
  "",
  " Bash command",
  "   printf x > .claude/settings.local.json",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No, and tell Claude what to do differently (esc)",
].join("\n");
export const TRUST_DIALOG = [" Accessing workspace:", " Quick safety check: Is this a project you created or one you trust? ...", " ❯ No, exit", "   Yes, I trust this folder", " Enter to confirm · Esc to cancel"].join("\n");
