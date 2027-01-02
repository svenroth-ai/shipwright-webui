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
  /** For the Info panel: the model Codex said it runs, and how much context its last answer held. Kept across a resume. */
  model: string | null = null;
  contextTokens: number | null = null;
  /** A compaction came after `contextTokens`, so that number is the one before it. */
  compacted = false;
  readonly requests = new CodexRequests();
  /** The answers `open()` awaits, by request id. */
  readonly waiting = new Map<RpcId, Waiting>();
  /** Writes to the child of this chat. */
  write: (line: string) => void = () => undefined;
  private nextId = 0;
  private noticed = 0;

  /**
   * A notice about what Codex sent: capped in length, and in number like Claude's diagnostics. `kept`: the answer to
   * something the user did (a stop, a message, the turn), which the cap never swallows.
   */
  notice(s: ChatSession, message: string, level: "warn" | "error", kept = false): void {
    if (!kept && this.noticed++ >= CHAT_LIMITS.diagnosticItems) return;
    s.addNotice(clip(message, NOTICE_CHARS), level);
  }

  /** Messages written and not yet refused: an answer to anything else is not news. */
  readonly sent = new Set<string>();

  id(prefix: string): string {
    const id = `${prefix}-${++this.nextId}`;
    this.sent.add(id);
    return id;
  }

  reset(): void {
    this.threadId = null;
    this.turnId = null;
    this.noticed = 0;
    this.sent.clear();
    this.requests.clear();
    this.waiting.clear();
  }
}
