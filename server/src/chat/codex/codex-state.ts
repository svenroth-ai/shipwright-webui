/*
 * codex-state.ts — what one chat's Codex process has told so far (FR-01.86): shared by the driver (codex-driver.ts),
 * which builds the lines, and the reader (codex-reader.ts), which reads the answers.
 */
import { CHAT_LIMITS, clip } from "../chat-limits.js";
import type { ChatSession } from "../chat-session.js";
import { CodexRequests } from "./codex-approvals.js";
import type { Json, RpcId } from "./codex-rpc.js";

const NOTICE_CHARS = 500;

export interface Waiting { resolve(result: Json): void; reject(error: { message: string }): void }

export class CodexState {
  threadId: string | null = null;
  turnId: string | null = null;
  readonly requests = new CodexRequests();
  /** The answers `open()` awaits, by request id. */
  readonly waiting = new Map<RpcId, Waiting>();
  /** Writes to the child of this chat. */
  write: (line: string) => void = () => undefined;
  private nextId = 0;
  private noticed = 0;

  /** A notice about what Codex sent: capped in number and length, like Claude's diagnostics. */
  notice(s: ChatSession, message: string, level: "warn" | "error"): void {
    if (this.noticed >= CHAT_LIMITS.diagnosticItems) return;
    this.noticed++;
    s.addNotice(clip(message, NOTICE_CHARS), level);
  }

  id(prefix: string): string { return `${prefix}-${++this.nextId}`; }

  reset(): void {
    this.threadId = null;
    this.turnId = null;
    this.noticed = 0;
    this.requests.clear();
    this.waiting.clear();
  }
}
