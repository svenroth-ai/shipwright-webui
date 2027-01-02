/*
 * chat-driver.ts — the ONE seam between the chat engine and the client program that answers (FR-01.86).
 *
 * Client-neutral: the session (items, frames, cards), the child process, the manager, the WebSocket and the
 * wire types. Behind a driver: how the program is found and started, the bytes written to it, how its lines
 * become items, and where the earlier conversation comes from. A line to the child is one string: Claude's
 * stream-json and a JSON-RPC client (`codex app-server`) both fit that.
 */
import type { ClaudeVersionInfo } from "../core/cli-compat.js";
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import type { ChatDeps } from "./chat-deps.js";
import type { HistoryDeps, OwnFingerprint } from "./chat-history-load.js";
import type { HistorySection } from "./chat-history-page.js";
import type { SessionSignal } from "./chat-reducer.js";
import type { ChatSession } from "./chat-session.js";
import type { ChatItem, ChatMode, ChatQuestion } from "./chat-types.js";

/** What a client offers. A method that only some clients can have is named by its flag, and is not called without it. */
export interface ChatCapabilities {
  /** The permission modes a chat of this client can be in. */
  modes: readonly ChatMode[];
  /** `plan` answers a plan card. */
  planApproval: boolean;
  /** `cancelMessage` takes a waiting message back. */
  takeBack: boolean;
  /** `listCommands` asks for the slash commands. */
  slashCommands: boolean;
  /** `toolStatus` asks which tool services are connected. */
  toolAccess: boolean;
  /** The chat can be connected to the client's own remote control (chat-remote.ts). */
  remoteControl: boolean;
}

/** The part of a task that starts its conversation. */
export interface ChatArgvTask {
  sessionUuid: string;
  cwd: string;
  title: string;
  pluginDirs: string[];
  parentSessionUuid?: string;
  /** The id another client gave this conversation (chat-thread-id.ts). */
  threadId?: string;
}

export interface ChatLaunchInput {
  task: ChatArgvTask;
  /** Whether the conversation exists already: decides fresh versus resume. */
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

/** The program a chat starts, and the version warning it carries. */
export interface ChatProgram {
  cli: { ok: true; file: string; prefix: string[]; version: ClaudeVersionInfo | null };
  /** Set when the installed version differs from the verified one and is not newer (E-17). */
  unverified: string | null;
}

export type ApprovalReply =
  | { allow: true; input: Record<string, unknown>; remember?: unknown[] }
  | { allow: false; message: string };

/** The reading side of one chat: it turns the child's lines into changes of its session. */
export interface ChatReader {
  /** One line the child printed, as an event only this driver understands. */
  read(line: string): unknown;
  /** Put the event into the session; a signal ends the chat. */
  apply(event: unknown): SessionSignal | null;
  /** A line over the size limit was dropped: a client that cannot go on without it ends the chat here. */
  oversize?(): SessionSignal;
  /** The process is gone or a new one begins: forget what was half read. */
  endSession(): void;
}

/** The earlier conversation of one chat: its read, its retries and its seeding of the session. */
export interface ChatHistory {
  start(): void;
  /** What a page waits for before its first snapshot. */
  fresh(): Promise<void>;
  /** What a start waits for. */
  readonly pending: Promise<void>;
  stop(): void;
}

export interface ChatHistoryInput {
  deps: HistoryDeps;
  session: ChatSession;
  sessionId: string | undefined;
  /** A child exists or is being started. */
  spawned: () => boolean;
  /** The last items of every seed ("Not sent" messages, why the chat was ended). */
  tail: () => ChatItem[];
  lastOwn?: OwnFingerprint;
  ownPid: () => number | undefined;
  hasChild: () => boolean;
}

export type OlderDeps = Pick<ChatDeps, "findSession" | "readTail" | "historyWindowBytes" | "now">;
export type OlderAnswer = { status: 200; section: HistorySection } | { status: 404 | 409 | 500 | 503; error: string };

/** What a handshake can tell the chat. */
export interface ChatOpened {
  /** The id the client gave this conversation; the manager keeps it as the task's `threadId`. */
  conversationId?: string;
}

/** The id of the task's conversation: Claude's is the task's session id, another client's is the one it assigned. */
export const conversationIdOf = (driver: Pick<ChatDriver, "client">, task: Pick<ExternalTask, "sessionUuid" | "threadId">): string | undefined =>
  driver.client === "claude" ? task.sessionUuid : task.threadId;

export interface ChatContextFacts { model: string | null; tokens: number | null; compactedSince: boolean }

export interface ChatDriver {
  readonly client: "claude" | "codex";
  readonly capabilities: ChatCapabilities;

  /** What the Info panel shows of a conversation whose client writes no file the server reads (Codex). */
  facts?(): ChatContextFacts;
  /** The program to start, or a `ChatRefusal` (not installed, version too old). */
  program(deps: ChatDeps): ChatProgram;
  /** The task's earlier conversation, or null when it has none. */
  findConversation(deps: ChatDeps, task: ExternalTask): Promise<{ mtimeMs: number; sizeBytes: number; path?: string } | null>;
  /** The arguments that start or resume the conversation, after the program's own prefix. */
  launchArgs(input: ChatLaunchInput): string[];
  /** What the child gets on top of the chat environment. */
  launchEnv?(task: ExternalTask): Record<string, string>;
  /** The first words to a new child. A client that needs a handshake before a message resolves when it is done. */
  open(session: ChatSession, write: (line: string) => void, input?: ChatLaunchInput): void | Promise<ChatOpened | void>;
  reader(session: ChatSession): ChatReader;
  history(input: ChatHistoryInput): ChatHistory;
  /** The next older section of the conversation, ending at `ask.before`. */
  olderPage(deps: OlderDeps, sessionId: string, ask: { before: number; token: string }, deadline: number): Promise<OlderAnswer>;

  // ---- the lines to the child ------------------------------------------------------------------
  /** A message. `running`: a turn is under way, the message joins it or waits for it. */
  send(text: string, message: { messageId: string; sessionId: string | null; running: boolean }): string;
  interrupt(requestId: string): string;
  /** The answer to a permission request. */
  approve(requestId: string, reply: ApprovalReply): string;
  /** The answer to a question request. */
  answer(requestId: string, questions: ChatQuestion[], answers: Record<string, string>): string;
  /** null: the client takes the change without a line, and confirms nothing. */
  setMode(requestId: string, mode: ChatMode): string | null;
  setModel(requestId: string, model: string): string | null;
  /** `planApproval` */
  plan(requestId: string, approve: boolean, input: Record<string, unknown>): string;
  /** `takeBack` */
  cancelMessage(requestId: string, messageId: string): string;
  /** `slashCommands` */
  listCommands(requestId: string): string;
  /** `toolAccess` */
  toolStatus(requestId: string): string;
}
