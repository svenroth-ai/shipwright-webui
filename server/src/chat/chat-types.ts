/*
 * chat-types.ts — the client-facing model of the chat engine (FR-01.86).
 *
 * The WebSocket speaks THIS model, never the CLI's wire format: that stays
 * behind chat-protocol.ts, so a CLI change touches one file and the live
 * contract test. Items are what a chat screen draws; frames are how the server
 * keeps a screen in step.
 */

/** The permission modes chat offers. `bypassPermissions` is never one of them (E-4). */
export const CHAT_MODES = ["default", "acceptEdits", "auto", "plan"] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

export function isChatMode(value: unknown): value is ChatMode {
  return typeof value === "string" && (CHAT_MODES as readonly string[]).includes(value);
}

/** idle: no turn (a process may or may not exist). starting: the child is spawned, no init yet. running: system/init until result. ended: the child is gone. */
export type ChatStatus = "starting" | "idle" | "running" | "ended";

export type DecisionState = "pending" | "allowed" | "denied" | "answered" | "approved" | "rejected" | "expired" | "withdrawn";

export interface ChatQuestion {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

export type ChatItem =
  | { kind: "user"; id: string; text: string; ts: number; images?: string[]; queued?: boolean; truncated?: boolean; clientId?: string; remote?: true; /** The server's own message that continues a turn after a restart. */ continued?: true; /** Claude Code is being asked to take it back. */ takingBack?: boolean; /** Taken back: "hidden" is not shown, "kept" reads "Not sent" until its text is back in a field or it is removed; "none" (only in a patch) lifts the mark: it did run. */ takenBack?: "hidden" | "kept" | "none" }
  | { kind: "assistant_text"; id: string; text: string; done: boolean; truncated?: boolean }
  | { kind: "thinking"; id: string; text: string; done: boolean; truncated?: boolean }
  | { kind: "tool"; id: string; name: string; input: Record<string, unknown>; status: "running" | "done" | "error"; result?: string; truncated?: boolean; task?: ChatTask; resultMissing?: boolean; inputDropped?: boolean; /** The files a send call gave the user, once it succeeded and the copies settled; `file`: the stored picture. */ sent?: ChatSentFile[]; caption?: string; /** The pictures the result carried, one per image block: the stored file, or null. */ resultPictures?: (string | null)[] }
  | { kind: "permission"; id: string; toolName: string; input: Record<string, unknown>; description?: string; suggestions?: unknown[]; state: DecisionState; message?: string; truncated?: boolean; remote?: true; /** Absent: Claude asks. */ client?: "codex" }
  | { kind: "question"; id: string; questions: ChatQuestion[]; state: DecisionState; answers?: Record<string, string>; truncated?: boolean; remote?: true; client?: "codex" }
  | { kind: "plan"; id: string; plan: string; input: Record<string, unknown>; state: DecisionState; truncated?: boolean; remote?: true }
  | { kind: "notice"; id: string; text: string; level: "info" | "warn" | "error"; href?: string };

export type ChatItemKind = ChatItem["kind"];

/** One file Claude sent to the user: its base name, and the stored picture when it is one. */
export interface ChatSentFile {
  name: string;
  file?: string;
}

/** A result that the session released from memory in a long conversation reads as this text. */
export const CHAT_STUB_RESULT = "[result dropped: the session reached its size limit]";

/** The answer of `POST /api/chat/:taskId/older`: the next older section and where the one before it ends (null: the beginning). */
export interface ChatOlderPage {
  items: ChatItem[];
  before: number | null;
}

export type ChatTaskType = "agent" | "shell" | "other";
export type ChatTaskStatus = "running" | "completed" | "failed" | "stopped";

/** What Claude Code reports about an agent or a shell it started: it hangs on the tool item that started it. */
export interface ChatTask {
  taskId: string;
  type: ChatTaskType;
  description: string;
  subagentType?: string;
  background?: boolean;
  status: ChatTaskStatus;
  lastTool?: string;
  toolUses?: number;
  totalTokens?: number;
  durationMs?: number;
  /** What the agent reported back when it ended (clipped to the tool-result limit). */
  summary?: string;
}

/** A task the CLI lists as running in the background; the whole list is replaced every time. */
export interface ChatBackgroundTask {
  taskId: string;
  type: ChatTaskType;
  description: string;
}

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

/** Where a slash command comes from: Claude's own built-ins, the project's, or a skill or plugin. */
export type ChatCommandKind = "builtin" | "project" | "skill";

/** One slash command the message field offers (unit 3b). */
export interface ChatCommand {
  name: string;
  description: string;
  argumentHint: string;
  kind: ChatCommandKind;
}

/** What a model alias of the menu resolves to now (`sonnet` -> `claude-sonnet-5-5`), as the CLI listed it. */
export interface ChatModelChoice {
  value: string;
  model: string;
  /** The CLI's own display name for the entry, when it sent a plain one. */
  name?: string;
}

/** Everything a screen shows about the session besides its items. */
export interface ChatMeta {
  taskId: string;
  /** A skill chat has an authoritative persisted draft revision, independent of its streaming turn. */
  creatorRevision?: number;
  creatorNeedsRefresh?: boolean;
  toolAccess?: { restricted: boolean; tools?: string[]; services?: {name:string;status:"connected"|"pending"|"failed"|"needs-auth"|"disabled"|"unknown"}[]; skills?: string[]; plugins?: string[]; last?: {name:string;outcome:"requested"|"denied"|"succeeded"|"failed"}; partial?: boolean };
  status: ChatStatus;
  model: string | null;
  mode: ChatMode | null;
  sessionId: string | null;
  /** Why the session ended, when status is "ended". */
  endedReason?: ChatEndReason;
  /** Counts of CLI lines the engine could not interpret (AC-12). */
  unknownLines: number;
  /** Set for a Codex chat: controls only Claude has are hidden, texts name Codex. Absent: Claude. */
  client?: "codex";
  /** The server's own default model (environment, Claude's settings), used while the WebUI's `defaultModel` is unset. */
  hostDefaultModel?: string;
  /** The running process was started without a model chosen by hand. */
  startedOnDefault?: boolean;
  /** Tasks running in the background (at most 20), also after the turn has ended. */
  background?: ChatBackgroundTask[];
  /** What Claude Code says it is doing right now, or null. */
  activity?: string | null;
  /** The model aliases of the menu and the ids they resolve to, once the CLI listed them. */
  models?: ChatModelChoice[];
  /** Claude is compacting the conversation right now (absent: not). Set by the CLI's status line, cleared by the boundary, the turn's end and the exit. */
  compacting?: boolean;
  /** When the running turn (or the compaction) began, as the server's clock read it (ms since the epoch); absent when nothing runs. */
  turnStartedAt?: number;
  /** The conversation was read from the session file and its last turn was cut off (absent: not). */
  interrupted?: boolean;
  /** This Claude Code cannot take a waiting message back (absent: it can, as far as we know). */
  takeBackUnavailable?: boolean;
  /** The server's clock when this meta was made: with `turnStartedAt` the page corrects for a clock that differs from its own (R-8). */
  serverNow?: number;
}

export type ChatEndReason =
  | "process_ended"
  | "closed"
  | "idle_timeout"
  | "server_shutdown"
  | "bypass_detected"
  | "chat_cli_incompatible"
  | "task_closed"
  | "stopped"
  | "spawn_failed"
  | "session_switched"
  | "view_switched"
  | "made_room"
  | "task_taken";

/** Server -> client frames. Every frame but `error` carries the session sequence number (E-13). */
export type ChatServerFrame =
  | { type: "snapshot"; seq: number; meta: ChatMeta; items: ChatItem[]; commands?: ChatCommand[]; olderBefore?: number | null; olderToken?: string | null }
  | { type: "item_added"; seq: number; item: ChatItem }
  | { type: "item_updated"; seq: number; id: string; kind: ChatItemKind; appendText?: string; patch?: Partial<ChatItem> }
  | { type: "status"; seq: number; meta: ChatMeta }
  | { type: "commands"; seq: number; commands: ChatCommand[] }
  | { type: "turn_end"; seq: number; ok: boolean; subtype: string; usage: ChatUsage; costUsd: number | null; durationMs: number | null }
  | { type: "error"; code: ChatErrorCode; message: string; clientId?: string }
  /** Answer to the page that asked to take a message back: no sequence number, sent to that socket only. */
  | { type: "take_back"; id: string; result: ChatTakeBackResult; handback?: ChatHandback }
  /** Answer to a client `ping`: liveness only, no sequence number (E-1). */
  | { type: "pong" };

/** taken: it never runs; already_started: it runs; unavailable: it cannot be taken back; busy: it is already being asked. */
export type ChatTakeBackResult = "taken" | "already_started" | "unavailable" | "busy";

/** What goes back into the message field: the text as typed and the stored image paths that are still there. */
export interface ChatHandback {
  text: string;
  images: string[];
  missingImages: number;
}

/** Client -> server frames. */
export interface AssistantOptions { model: string; mode: "dontAsk" | ChatMode }
export type ChatClientFrame =
  | { type: "send"; text: string; assistantOptions?: AssistantOptions; images?: string[]; clientId?: string; creator?: { revision: number; reference?: string; restart?: true; librarySkill?: { name: string; references: string[] } } }
  | { type: "permission"; id: string; decision: "allow" | "deny"; message?: string; remember?: boolean }
  | { type: "answer"; id: string; answers: Record<string, string> }
  | { type: "plan"; id: string; decision: "approve" | "keep_planning" }
  /** A waiting message: edit or remove. A message kept as "Not sent": edit restores it, remove hides it. */
  | { type: "take_back"; id: string; action: "edit" | "remove" }
  /** The page has put a handed-back message into its field. */
  | { type: "take_back_done"; id: string }
  | { type: "stop" }
  | { type: "end" }
  | { type: "set_mode"; mode: string }
  | { type: "set_model"; model: string | null }
  /** App-level liveness probe, answered with `pong` beside the frame chain (E-1). */
  | { type: "ping" };

/** The largest inbound frame the server reads (bytes, UTF-8). The page refuses to send a bigger one. */
export const CHAT_INBOUND_FRAME_BYTES = 256 * 1024;

/** The codes an `error` frame (or an upgrade refusal, or a paste refusal) can carry. */
export const CHAT_ERROR_CODES = [
  "chat_disabled",
  "task_not_found",
  "task_cwd_unresolvable",
  "origin_refused",
  "folder_not_trusted",
  "assistant_task",
  "assistant_options_refused",
  "codex_task",
  "task_done",
  "terminal_session_running",
  "session_maybe_live_elsewhere",
  "chat_cli_unsupported",
  "cli_not_found",
  "spawn_failed",
  "handshake_failed",
  "thread_mismatch",
  "chat_session_running",
  "invalid_frame",
  "frame_too_large",
  "invalid_mode",
  "invalid_model",
  "unknown_item",
  "already_decided",
  "not_running",
  "turn_running",
  "image_not_allowed",
  "process_ended",
  "session_ended",
  /** `sw` refused a message of a 2.0 change; the sentence is its own. */
  "sw_refused",
  "start_cancelled",
  "too_many_frames",
  "session_clear_refused",
  "usage_credits_refused",
  "no_conversation",
  "task_view_terminal",
  "view_switching",
  "chat_view",
  "sw_draft",
  "view_switch_needs_confirm",
  "chat_still_running",
  "terminal_still_running",
  "too_many_chats",
  "message_taken_back",
] as const;
export type ChatErrorCode = (typeof CHAT_ERROR_CODES)[number];

/** A refusal with a code the caller maps to a frame or an HTTP status. */
export class ChatRefusal extends Error {
  constructor(readonly code: ChatErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ChatRefusal";
  }
}
