/*
 * chat-protocol-status.ts — the CLI's status lines that are not part of the conversation
 * (FR-01.86): the `task_*` family, `background_tasks_changed`, `task_summary`.
 * Only chat-protocol.ts imports this file; it is part of the one wire-format boundary.
 *
 * Nothing is trusted because it came from the CLI: every field is type-checked and clipped, an
 * unreadable line becomes a diagnostic (never an exception).
 */
import { CHAT_LIMITS, clip } from "./chat-limits.js";
import { redactAddresses } from "./chat-redact.js";
import type { ChatBackgroundTask, ChatTaskStatus, ChatTaskType } from "./chat-types.js";

type Json = Record<string, unknown>;

/** The fields a task line can change; absent means "this line says nothing about it". */
export interface CliTaskPatch {
  type?: ChatTaskType;
  description?: string;
  subagentType?: string;
  background?: boolean;
  status?: ChatTaskStatus;
  lastTool?: string;
  toolUses?: number;
  totalTokens?: number;
  durationMs?: number;
  summary?: string;
}

export type CliStatusEvent =
  /** One of the four `task_*` lines, normalised. `toolUseId` is null when the line carries none (`task_updated`). */
  | { kind: "task"; phase: "started" | "progress" | "updated" | "notification"; taskId: string; toolUseId: string | null; patch: CliTaskPatch }
  /** `background_tasks_changed`: the whole current list, at most MAX_BACKGROUND entries. */
  | { kind: "background_tasks"; tasks: ChatBackgroundTask[] }
  /** `task_summary`: what Claude Code says it is doing now; null when it stopped saying so. */
  | { kind: "activity"; text: string | null }
  /** `system/bridge_state`: where the Remote Control connection stands (the value is the CLI's own word, clipped). */
  | { kind: "remote_state"; state: string; epoch: number | null }
  /** `system/code_change_published`: a pull or merge request was created or touched. Raw strings; chat-session-status.ts cleans and bounds them. */
  | { kind: "published"; url: string; provider: string; repo: string; identifier: string; action: string }
  /** `system/notification`: the CLI's own notice for the user. Raw strings, cleaned where the notice is built. */
  | { kind: "cli_notice"; key: string; text: string }
  /** `command_lifecycle`: a message that came from another device was queued, started or completed. */
  | { kind: "remote_command"; uuid: string; state: string }
  | { kind: "ignored"; reason: string }
  | { kind: "diagnostic"; reason: string; sample: string };

/** The most background entries one list keeps (E-2). */
export const MAX_BACKGROUND = 20;
const MAX_LINE_CHARS = 200;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined);
const short = (v: unknown): string | undefined => { const s = str(v); return s === null ? undefined : clip(s.replace(/\s+/g, " ").trim(), MAX_LINE_CHARS); };

function bad(reason: string, line: string): CliStatusEvent {
  return { kind: "diagnostic", reason, sample: clip(redactAddresses(line), CHAT_LIMITS.diagnosticSampleChars) };
}

/** `local_agent` is an agent, `local_bash` a shell, anything else is shown without a symbol of its own. */
export function taskTypeOf(raw: unknown): ChatTaskType {
  return raw === "local_agent" ? "agent" : raw === "local_bash" ? "shell" : "other";
}

/** Status words of the CLI: completed and failed are final, killed/stopped/cancelled mean it was stopped, anything else is still running (R-11). */
export function taskStatusOf(raw: unknown, final = false): ChatTaskStatus {
  if (raw === "completed" || raw === "failed") return raw;
  if (raw === "killed" || raw === "stopped" || raw === "cancelled") return "stopped";
  return final && raw !== "running" ? "stopped" : "running"; // a notification is a final line: a word we do not know ends the task (D-5)
}

function usageOf(u: unknown): Pick<CliTaskPatch, "toolUses" | "totalTokens" | "durationMs"> {
  if (!isObj(u)) return {};
  const out: Pick<CliTaskPatch, "toolUses" | "totalTokens" | "durationMs"> = {};
  const tools = count(u.tool_uses);
  const tokens = count(u.total_tokens);
  const ms = count(u.duration_ms);
  if (tools !== undefined) out.toolUses = tools;
  if (tokens !== undefined) out.totalTokens = tokens;
  if (ms !== undefined) out.durationMs = ms;
  return out;
}

function withDefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

function parseTask(subtype: string, m: Json, line: string): CliStatusEvent {
  const taskId = str(m.task_id);
  if (taskId === null || taskId === "") return bad(`${subtype} without task_id`, line);
  const toolUseId = str(m.tool_use_id) === "" ? null : str(m.tool_use_id);
  if (subtype === "task_started") {
    return { kind: "task", phase: "started", taskId, toolUseId, patch: withDefined({ type: taskTypeOf(m.task_type), description: short(m.description), subagentType: short(m.subagent_type), background: typeof m.is_backgrounded === "boolean" ? m.is_backgrounded : undefined, status: "running" as const }) };
  }
  if (subtype === "task_progress") {
    return { kind: "task", phase: "progress", taskId, toolUseId, patch: withDefined({ description: short(m.description), lastTool: short(m.last_tool_name), ...usageOf(m.usage) }) };
  }
  if (subtype === "task_updated") {
    const p = isObj(m.patch) ? m.patch : {};
    return { kind: "task", phase: "updated", taskId, toolUseId, patch: withDefined({ status: str(p.status) === null ? undefined : taskStatusOf(p.status), description: short(p.description) }) };
  }
  const summary = str(m.summary);
  return { kind: "task", phase: "notification", taskId, toolUseId, patch: withDefined({ status: str(m.status) === null ? undefined : taskStatusOf(m.status, true), summary: summary === null ? undefined : clip(summary, CHAT_LIMITS.toolResultBytes), ...usageOf(m.usage) }) };
}

function parseBackground(m: Json, line: string): CliStatusEvent {
  if (m.tasks === undefined) return { kind: "ignored", reason: "system:background_tasks_changed" }; // no list at all: nothing to apply
  if (!Array.isArray(m.tasks)) return bad("background_tasks_changed without a tasks list", line);
  const tasks: ChatBackgroundTask[] = [];
  const seen = new Set<string>();
  for (const t of m.tasks) {
    if (!isObj(t)) continue;
    const taskId = str(t.task_id);
    if (taskId === null || taskId === "" || seen.has(taskId)) continue;
    seen.add(taskId);
    tasks.push({ taskId, type: taskTypeOf(t.task_type), description: short(t.description) ?? "" });
    if (tasks.length >= MAX_BACKGROUND) break;
  }
  return { kind: "background_tasks", tasks };
}

/** Without its address there is nothing to name: the line is dropped. */
function parsePublished(m: Json): CliStatusEvent {
  const url = str(m.url);
  if (url === null || url === "") return { kind: "ignored", reason: "system:code_change_published" };
  const identifier = typeof m.identifier === "number" ? String(m.identifier) : (str(m.identifier) ?? "");
  return { kind: "published", url, provider: str(m.provider) ?? "", repo: str(m.repo) ?? "", identifier, action: str(m.action) ?? "" };
}

function parseNotification(m: Json): CliStatusEvent {
  const text = str(m.text);
  return text === null || text === "" ? { kind: "ignored", reason: "system:notification" } : { kind: "cli_notice", key: str(m.key) ?? "", text };
}

/** A `system` line of one of the subtypes this file knows; null for any other subtype. */
export function parseStatusSystem(subtype: string, m: Json, line: string): CliStatusEvent | null {
  switch (subtype) {
    case "task_started":
    case "task_progress":
    case "task_updated":
    case "task_notification":
      return parseTask(subtype, m, line);
    case "background_tasks_changed":
      return parseBackground(m, line);
    case "code_change_published":
      return parsePublished(m);
    case "notification":
      return parseNotification(m);
    case "bridge_state": {
      const state = str(m.state);
      return state === null || state === "" ? { kind: "diagnostic", reason: "bridge_state without state", sample: "" } : { kind: "remote_state", state: clip(state, 40), epoch: count(m.bridge_epoch) ?? null };
    }
    case "task_summary": {
      const detail = short(m.detail);
      return { kind: "activity", text: detail === undefined || detail === "" ? null : detail };
    }
    default:
      return null;
  }
}

/** A top-level `command_lifecycle` line. */
export function parseCommandLifecycle(m: Json, line: string): CliStatusEvent {
  const uuid = str(m.command_uuid);
  const state = str(m.state);
  return uuid === null || uuid === "" || state === null ? bad("command_lifecycle without command_uuid or state", line) : { kind: "remote_command", uuid: clip(uuid, 80), state: clip(state, 40) };
}
