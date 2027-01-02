/*
 * chat-deps.ts — everything the chat manager reaches outside itself for
 * (FR-01.86). One interface so the tests inject each seam and the wiring
 * (chat-wiring.ts) is the only place that knows the real singletons.
 */
import type { ExternalTask } from "../core/sdk-sessions-store.js";
import type { AssistantTaskVerdict } from "../external/assistant-start/assistant-task.js";
import type { FolderTrust } from "../external/assistant-start/folder-trust.js";
import type { ClaudeVersionInfo } from "../core/cli-compat.js";
import type { TailRead } from "../core/session-jsonl-io.js";
import type { ChatSpawnFn } from "./chat-process.js";

export interface ChatPtyView {
  /** A pty exists for the task. */
  has(taskId: string): boolean;
  /** When a killed pty of the task has not exited yet: the kill time; else null. */
  stoppingSince(taskId: string): number | null;
  /** Rejects while an earlier terminal of the task may still run in the PTY host. */
  preflight(taskId: string): Promise<void>;
}

export interface ChatDeps {
  getTask(taskId: string): ExternalTask | undefined;
  /** A saved 2.0 draft (core/sw-draft.ts): no chat child starts for it; absent where no projects exist. */
  isSwDraft?(task: ExternalTask): boolean;
  /** Hands a message of a 2.0 chat to `sw message` (chat-sw.ts). */
  swSend?: import("./chat-sw.js").SwSend;
  /** The Stop of a 2.0 chat while a step runs (chat-sw-stop.ts). */
  swStop?: import("./chat-sw-stop.js").SwChatStop;
  /** Where a 2.0 chat's pictures are stored: central, never the working copy. */
  swPastesDir?(taskId: string): string | undefined;
  assistantConversations?: import("./assistant-conversation.js").AssistantConversationRuntime;
  /** The row re-read from disk (a claim written by another process never reaches this process's memory); absent in tests. */
  refreshTask?(taskId: string): Promise<ExternalTask | undefined>;
  /** Marks the task launched like the launch route does (E-3). */
  markLaunched(taskId: string): Promise<void>;
  /** Keep the id a client gave the conversation (chat-driver.ts) as the task's `threadId`, only while it has none; answers the id the task then has. */
  saveThreadId(taskId: string, threadId: string): Promise<string>;
  /** How long a client's handshake may take (chat-handshake.ts); tests shorten it. */
  handshakeTimeoutMs?: number;
  pty: ChatPtyView;
  /** A live process holds the task's session: this server's terminal, or a registered Claude other than `ownPid`, the chat's own child (chat-session-holder.ts). */
  sessionHeld(taskId: string, sessionUuid: string, ownPid?: number): Promise<boolean>;
  classifyAssistant(task: ExternalTask): AssistantTaskVerdict;
  folderTrust(realCwd: string): FolderTrust;
  /** The session JSONL of the uuid, filename-first (E-2, E-7). */
  findSession(sessionUuid: string): Promise<{ mtimeMs: number; sizeBytes: number; path?: string } | null>;
  /** The positional tail read of the earlier conversation (`[fromByte, EOF)`); absent: the real read of core/session-jsonl-io.ts. */
  readTail?(path: string, fromByte: number): Promise<TailRead>;
  /** The limit of that read in ms; absent: chat-history-load.ts's default. */
  historyTimeoutMs?: number;
  /** The window of one section of the earlier conversation; absent: chat-history-load.ts's default. */
  historyWindowBytes?: number;
  /** Where the task's pasted images live (E-20); `create` makes the folder. */
  pastesDir(task: ExternalTask): { dir: string; central: boolean };
  /** The task's own picture folder (chat-pictures.ts), always outside the repository; null: nothing is stored. */
  picturesDir(task: ExternalTask): string | null;
  /** The program and leading args of the CLI, or why there is none (E-18 seam inside). */
  resolveCli(): { ok: true; file: string; prefix: string[]; version: ClaudeVersionInfo | null } | { ok: false; reason: string };
  /** The `taskView` setting, read fresh: a start is refused unless it says "chat". */
  taskView(): Promise<"terminal" | "chat" | undefined>;
  /** Explicit operator authoring sessions are always presented as chats. */
  isCreatorTask?(taskId: string): boolean;
  isOrganizationCreatorTask?(taskId:string):boolean;
  organizationCreatorInput?(taskId:string,text:string):string|undefined;
  /** Settings `chatDefaultMode` (E-12): the permission mode of a chat started without a choice. Absent in tests. */
  chatDefaults?(): Promise<import("./chat-defaults.js").ChatDefaults>;
  chatDefaultMode?(): Promise<string | undefined>;
  spawn: ChatSpawnFn;
  env(): NodeJS.ProcessEnv;
  now(): number;
  /** Idle limit in ms (E-11). */
  idleMs: number;
  /** Most chats (processes) running at once; a start at the limit ends a resting one or is refused (unit 4c). */
  maxProcesses: number;
}
