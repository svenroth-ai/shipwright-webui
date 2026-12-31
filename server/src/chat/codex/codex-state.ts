/*
 * codex-state.ts — what one chat's Codex process has told so far (FR-01.86): shared by the driver (codex-driver.ts),
 * which builds the lines, and the reader (codex-reader.ts), which reads the answers.
 */
import { CodexRequests } from "./codex-approvals.js";
import type { Json, RpcId } from "./codex-rpc.js";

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

  id(prefix: string): string { return `${prefix}-${++this.nextId}`; }

  reset(): void {
    this.threadId = null;
    this.turnId = null;
    this.requests.clear();
    this.waiting.clear();
  }
}
