/*
 * chat-protocol.ts — the ONLY file that knows the Claude Code CLI's stream-json
 * wire format (FR-01.86, E-14, AC-12).
 *
 * `claude -p --input-format stream-json --output-format stream-json` is a
 * documented flag set, but its control subset (`control_request` /
 * `control_response`, `can_use_tool`, `interrupt`, `set_model`,
 * `set_permission_mode`) is not a documented contract. Everything the engine
 * does with those lines goes through here, and `chat-cli-contract.live.test.ts`
 * proves the shapes against the installed CLI. A CLI change therefore touches
 * this file and that test, nothing else.
 *
 *   parseCliLine(line)  one stdout line -> one typed CliEvent (never throws;
 *                       unreadable or unknown input becomes a `diagnostic`)
 *   encode*()           one stdin line (LF-terminated) per message
 */
import { CHAT_LIMITS, clip } from "./chat-limits.js";
import { redactAddresses } from "./chat-redact.js";
import { readTerminalNames } from "./chat-commands.js";
import { resultImagesOf } from "./chat-picture-calls.js";
import { parseCommandLifecycle, parseStatusSystem, type CliStatusEvent } from "./chat-protocol-status.js";
import { inventory, type ToolAccess } from "./chat-tool-access.js";
import { isChatMode } from "./chat-types.js";

export type { CliTaskPatch } from "./chat-protocol-status.js";

type Json = Record<string, unknown>;

export interface CliBlockUse { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
export type CliAssistantBlock = { type: "text"; text: string } | { type: "thinking"; text: string } | CliBlockUse;

export interface CliStreamEvent {
  type: "message_start" | "content_block_start" | "content_block_delta" | "content_block_stop" | "message_delta" | "message_stop";
  messageId?: string;
  index?: number;
  /** content_block_start: the kind of block that opened. */
  blockType?: "text" | "thinking" | "tool_use";
  toolUseId?: string;
  toolName?: string;
  /** content_block_delta: what the delta carries. */
  delta?: { kind: "text" | "thinking" | "input_json"; text: string };
}

export interface CliToolResult { references?: string[]; toolUseId: string; content: string; isError: boolean; /** The base64 data of the result's image blocks (chat-picture-calls.ts). */ images?: string[] }

export interface CliUsage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number }

export type CliEvent =
  /** A `system/status` line that names the permission mode; it may name the compaction status at the same time (R-6). */
  | { kind: "mode_status"; permissionMode: string; compacting: boolean }
  /** Any other `system/status` line: whether Claude is compacting the conversation right now (measured: `status: "compacting"` until a line with another or no status). */
  | { kind: "compaction"; on: boolean }
  | { kind: "init"; inventory?: Partial<ToolAccess>; tools?:string[]; model: string | null; permissionMode: string | null; sessionId: string | null; capabilities: unknown; /** Names the start line lists as terminal-only (never offered in the chat). */ terminalCommands?: string[] }
  | { kind: "stream"; event: CliStreamEvent }
  | { kind: "assistant"; messageId: string; blocks: CliAssistantBlock[] }
  /** `isReplay` is true for a line the CLI echoes back (the text of a message it starts on); a summary or tool result is not a replay. Absent = a replay (hand-built test events). */
  | { kind: "user_replay"; text: string | null; toolResults: CliToolResult[]; isReplay?: boolean; /** The line's own id: a message that came from another device carries the id its `command_lifecycle` lines announced. */ uuid?: string; /** Who the line says wrote it (`origin.kind`), when it says anything. */ origin?: string }
  | { kind: "compact_boundary" }
  /** `control_cancel_request`: the CLI no longer waits for the answer to this request (W). */
  | { kind: "request_withdrawn"; requestId: string }
  | { kind: "permission_request"; requestId: string; toolName: string; input: Record<string, unknown>; description?: string; suggestions?: unknown[]; toolUseId?: string }
  | { kind: "control_response"; requestId: string; ok: boolean; response: Json | null; error: string | null; /** e.g. `unsupported_request` */ errorCode?: string | null }
  | { kind: "result"; subtype: string; isError: boolean; usage: CliUsage; costUsd: number | null; durationMs: number | null; text: string | null; /** The `local_command` field of a result for a command answered without a model turn (compact, clear, ...). */ localCommand?: string | null }
  | { kind: "ignored"; reason: string }
  | { kind: "diagnostic"; reason: string; sample: string }
  | Exclude<CliStatusEvent, { kind: "diagnostic" | "ignored" }>;

/** `system` subtypes the CLI is known to send besides `init`; they carry nothing the chat model needs. */
const IGNORED_SYSTEM = new Set(["hook_started", "hook_response", "hook_progress", "thinking_tokens", "api_retry", "files_persisted", "session_title_changed", "permission_check_status", "post_turn_summary",
  "vcs_state_changed", // the tool line already shows the command that changed the repository (V-1)
]);

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function diag(reason: string, line: string): CliEvent {
  return { kind: "diagnostic", reason, sample: clip(redactAddresses(line), CHAT_LIMITS.diagnosticSampleChars) }; // a line may quote a Remote Control address (R-5)
}

/** The text of a tool_result `content` (string, or an array of text blocks; images are referenced, never inlined). */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "string" ? part : isObj(part) && part.type === "text" ? (str(part.text) ?? "") : isObj(part) && part.type === "image" ? "[image]" : ""))
    .filter((s) => s !== "")
    .join("\n");
}

function parseStreamEvent(e: Json): CliEvent {
  const type = str(e.type);
  switch (type) {
    case "message_start":
      return { kind: "stream", event: { type, messageId: str(isObj(e.message) ? e.message.id : null) ?? "" } };
    case "content_block_start": {
      const b = isObj(e.content_block) ? e.content_block : {};
      const bt = str(b.type);
      if (bt !== "text" && bt !== "thinking" && bt !== "tool_use") return { kind: "ignored", reason: `content_block_start:${bt ?? "?"}` };
      return { kind: "stream", event: { type, index: num(e.index), blockType: bt, ...(bt === "tool_use" ? { toolUseId: str(b.id) ?? "", toolName: str(b.name) ?? "" } : {}) } };
    }
    case "content_block_delta": {
      const d = isObj(e.delta) ? e.delta : {};
      const dt = str(d.type);
      const delta =
        dt === "text_delta" ? { kind: "text" as const, text: str(d.text) ?? "" }
        : dt === "thinking_delta" ? { kind: "thinking" as const, text: str(d.thinking) ?? "" }
        : dt === "input_json_delta" ? { kind: "input_json" as const, text: str(d.partial_json) ?? "" }
        : null;
      return delta === null ? { kind: "ignored", reason: `delta:${dt ?? "?"}` } : { kind: "stream", event: { type, index: num(e.index), delta } };
    }
    case "content_block_stop":
      return { kind: "stream", event: { type, index: num(e.index) } };
    case "message_delta":
    case "message_stop":
      return { kind: "stream", event: { type } };
    case "ping":
      return { kind: "ignored", reason: "stream:ping" };
    default:
      return { kind: "diagnostic", reason: `unknown stream_event type ${type ?? "?"}`, sample: clip(JSON.stringify(e), CHAT_LIMITS.diagnosticSampleChars) };
  }
}

function parseAssistant(m: Json, line: string): CliEvent {
  const msg = isObj(m.message) ? m.message : null;
  if (msg === null || !Array.isArray(msg.content)) return diag("assistant line without message.content", line);
  const blocks: CliAssistantBlock[] = [];
  for (const b of msg.content) {
    if (!isObj(b)) continue;
    if (b.type === "text") blocks.push({ type: "text", text: str(b.text) ?? "" });
    else if (b.type === "thinking") blocks.push({ type: "thinking", text: str(b.thinking) ?? "" });
    else if (b.type === "tool_use") blocks.push({ type: "tool_use", id: str(b.id) ?? "", name: str(b.name) ?? "", input: isObj(b.input) ? b.input : {} });
  }
  return { kind: "assistant", messageId: str(msg.id) ?? "", blocks };
}

function parseUser(m: Json): CliEvent {
  const content = isObj(m.message) ? m.message.content : undefined;
  const isReplay = m.isReplay === true;
  const uuid = typeof m.uuid === "string" && m.uuid !== "" ? { uuid: clip(m.uuid, 80) } : {};
  const origin = m.origin === undefined || m.origin === null ? {} : { origin: clip((isObj(m.origin) ? str(m.origin.kind) : null) ?? "unknown", 40) };
  if (typeof content === "string") return { kind: "user_replay", text: content, toolResults: [], isReplay, ...uuid, ...origin };
  const toolResults: CliToolResult[] = [];
  let text: string | null = null;
  for (const b of Array.isArray(content) ? content : []) {
    if (!isObj(b)) continue;
    if (b.type === "tool_result") {
      const images = resultImagesOf(b.content);
      const references = Array.isArray(b.content) ? b.content.filter(part => isObj(part) && part.type === "tool_reference" && typeof part.tool_name === "string").map(part => part.tool_name as string) : [];
      toolResults.push({ ...(references.length ? { references } : {}), toolUseId: str(b.tool_use_id) ?? "", content: resultText(b.content), isError: b.is_error === true, ...(images.length > 0 ? { images } : {}) });
    }
    else if (b.type === "text" && text === null) text = str(b.text);
  }
  return { kind: "user_replay", text, toolResults, isReplay, ...uuid, ...origin };
}

/**
 * "Always allow" may only be remembered for THIS session: a suggestion aimed at the user's or the project's
 * settings files is dropped, and so is one that would switch to a mode chat does not offer (bypassPermissions).
 */
function safeSuggestions(raw: unknown): unknown[] | null {
  if (!Array.isArray(raw)) return null;
  const kept = raw.filter((s) => isObj(s) && s.destination === "session" && (s.type !== "setMode" || isChatMode(s.mode)));
  return kept.length > 0 ? kept : null;
}

function parseControlRequest(m: Json, line: string): CliEvent {
  const req = isObj(m.request) ? m.request : null;
  const requestId = str(m.request_id);
  if (req === null || requestId === null) return diag("control_request without request_id or request", line);
  if (req.subtype !== "can_use_tool") return diag(`unknown control_request subtype ${str(req.subtype) ?? "?"}`, line);
  return {
    kind: "permission_request",
    requestId,
    toolName: str(req.tool_name) ?? "",
    input: isObj(req.input) ? req.input : {},
    ...(str(req.description) !== null ? { description: str(req.description) as string } : {}),
    ...(safeSuggestions(req.permission_suggestions) ? { suggestions: safeSuggestions(req.permission_suggestions) as unknown[] } : {}),
    ...(str(req.tool_use_id) !== null ? { toolUseId: str(req.tool_use_id) as string } : {}),
  };
}

function parseResult(m: Json): CliEvent {
  const u = isObj(m.usage) ? m.usage : {};
  return {
    kind: "result",
    subtype: str(m.subtype) ?? "unknown",
    isError: m.is_error === true,
    usage: { inputTokens: num(u.input_tokens), outputTokens: num(u.output_tokens), cacheReadTokens: num(u.cache_read_input_tokens), cacheCreationTokens: num(u.cache_creation_input_tokens) },
    costUsd: typeof m.total_cost_usd === "number" ? m.total_cost_usd : null,
    durationMs: typeof m.duration_ms === "number" ? m.duration_ms : null,
    text: str(m.result),
    localCommand: str(m.local_command),
  };
}

/** One stdout line (already split on LF, CR stripped) -> one event. Never throws. */
export function parseCliLine(line: string): CliEvent {
  let m: unknown;
  try {
    m = JSON.parse(line);
  } catch {
    return diag("line is not JSON", line);
  }
  if (!isObj(m)) return diag("line is not a JSON object", line);
  switch (m.type) {
    case "system":
      if (m.subtype === "status") {
        const compacting = m.status === "compacting";
        return str(m.permissionMode) !== null ? { kind: "mode_status", permissionMode: str(m.permissionMode) as string, compacting } : { kind: "compaction", on: compacting };
      }
      if (m.subtype === "compact_boundary") return { kind: "compact_boundary" };
      if (m.subtype === "init") return { kind: "init", inventory: inventory(m), ...(Array.isArray(m.tools) && m.tools.every(t=>typeof t==="string") ? {tools:m.tools as string[]} : {}), model: str(m.model), permissionMode: str(m.permissionMode), sessionId: str(m.session_id), capabilities: m.capabilities ?? null, terminalCommands: readTerminalNames(m.terminal_slash_commands) };
      if (typeof m.subtype === "string") {
        const status = parseStatusSystem(m.subtype, m, line);
        if (status !== null) return status;
      }
      return typeof m.subtype === "string" && IGNORED_SYSTEM.has(m.subtype) ? { kind: "ignored", reason: `system:${m.subtype}` } : diag(`unknown system subtype ${str(m.subtype) ?? "?"}`, line);
    case "stream_event":
      if (m.parent_tool_use_id) return { kind: "ignored", reason: "subagent stream" };
      return isObj(m.event) ? parseStreamEvent(m.event) : diag("stream_event without event", line);
    case "assistant":
      return m.parent_tool_use_id ? { kind: "ignored", reason: "subagent assistant" } : parseAssistant(m, line);
    case "user":
      return parseUser(m);
    case "control_request":
      return parseControlRequest(m, line);
    case "control_cancel_request": {
      const requestId = str(m.request_id);
      return requestId === null || requestId === "" ? diag("control_cancel_request without request_id", line) : { kind: "request_withdrawn", requestId };
    }
    case "control_response": {
      const r = isObj(m.response) ? m.response : null;
      if (r === null) return { kind: "diagnostic", reason: "control_response without response", sample: "" }; // may quote a Remote Control request: never a sample (R-6)
      return { kind: "control_response", requestId: str(r.request_id) ?? "", ok: r.subtype === "success", response: isObj(r.response) ? r.response : null, error: str(r.error), errorCode: str(r.error_code) };
    }
    case "result":
      return parseResult(m);
    case "rate_limit_event":
      return { kind: "ignored", reason: "rate_limit_event" };
    case "command_lifecycle":
      return parseCommandLifecycle(m, line);
    case "tool_progress": // a heartbeat of a running tool; the chat shows tools by their own lines
      return { kind: "ignored", reason: "tool_progress" };
    case "conversation_reset": // `/clear`: the session id changes with the next start line, which ends the chat (E-7)
      return { kind: "ignored", reason: "conversation_reset" };
    default:
      return diag(`unknown line type ${typeof m.type === "string" ? clip(m.type, 40) : "?"}`, line);
  }
}

// ---- stdin ---------------------------------------------------------------------------------

const line = (o: unknown): string => `${JSON.stringify(o)}\n`;

/** A user turn. `content` is the text, with `[Attached image: <path>]` lines for pasted images; `uuid` is the id the CLI announces, replays and cancels it by. */
export function encodeUserMessage(content: string, uuid?: string, sessionId?: string | null): string {
  return line({ type: "user", ...(uuid ? { uuid, ...(sessionId ? { session_id: sessionId } : {}) } : {}), message: { role: "user", content }, parent_tool_use_id: null });
}

/** Takes back a message that still waits in the CLI's queue (undocumented, probed on 2.1.357; the live contract test covers it). */
export const encodeCancelAsyncMessage = (requestId: string, messageUuid: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "cancel_async_message", message_uuid: messageUuid } });

function respond(requestId: string, response: Json): string {
  return line({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });
}

export const encodeAllow = (requestId: string, updatedInput: Record<string, unknown>, updatedPermissions?: unknown[]): string =>
  respond(requestId, { behavior: "allow", updatedInput, ...(updatedPermissions && updatedPermissions.length > 0 ? { updatedPermissions } : {}) });

export const encodeDeny = (requestId: string, message: string): string => respond(requestId, { behavior: "deny", message });

/** Asks the CLI for its command list; answered without a model turn (unit 3b, E-1). */
export const encodeMcpStatus = (requestId: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "mcp_status" } });
export const encodeInitialize = (requestId: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "initialize" } });

/** Switches Remote Control on or off (`remote_control`: found in the CLI, not documented; proven by the live contract test). */
export const encodeRemoteControl = (requestId: string, enabled: boolean): string => line({ type: "control_request", request_id: requestId, request: { subtype: "remote_control", enabled } });

export const encodeInterrupt = (requestId: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "interrupt" } });

export const encodeSetModel = (requestId: string, model: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "set_model", model } });

export const encodeSetPermissionMode = (requestId: string, mode: string): string => line({ type: "control_request", request_id: requestId, request: { subtype: "set_permission_mode", mode } });
