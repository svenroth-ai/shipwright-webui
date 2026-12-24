/*
 * chat-continue.ts — a turn that a restart cut off continues by itself, once (FR-01.86). The reconnect at start offers a
 * one-shot token per chat whose record says a turn was running; whichever start the chat gets first takes it:
 *   - only a start MARKED as a continue start (the reconnect, "Connect now", the switch-on) sends the fixed message, and only
 *     when no message of the user waits for that start: the user's message wins;
 *   - a start a user clicked asks first whether a live process still holds the session (DO-NOT #5);
 *   - the count of continues in a row is on disk BEFORE the message goes out, or a turn that restarts the server would be
 *     continued without end;
 *   - directly before the start the end of the session log is read once: a turn that visibly ended is not continued.
 * A refusal, a skipped round or a veto takes the token and the mark: one attempt per interruption, never a second one.
 * Every drop of a token leaves a log line with the task id and a fixed code.
 */
import type { ChatDeps } from "./chat-deps.js";
import type { StartCause } from "./chat-lifecycle.js";
import { logNotContinued } from "./chat-continue-log.js";
import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { turnFinished } from "./chat-history.js";
import { rangeReaderOf, readWindow } from "./chat-history-window.js";
import { HISTORY_TAIL_BYTES } from "./chat-history-load.js";
import type { ChatLiveRecord } from "./chat-live-record.js";
import { writeLine, type Entry } from "./chat-manager-entry.js";
import { recordReason } from "./chat-record-reasons.js";
import { ChatRefusal } from "./chat-types.js";

export const MAX_AUTO_CONTINUES = 2;
const FLUSH_MS = 2_000;

type LogDeps = Pick<ChatDeps, "getTask" | "findSession" | "readTail" | "historyWindowBytes" | "sessionHeld">;

/** How a start says that it was made to carry the continue; a start a message caused never has the mark. */
export interface ContinueStart { continuation?: boolean }

/** Why the session cannot be resumed right now (a code), or null. */
export type HeldBy = () => Promise<string | null>;

/** Positive evidence in the end of the session log that the last turn ended; no file, or one that cannot be read, is none. */
async function lastTurnEnded(deps: LogDeps, taskId: string): Promise<boolean> {
  try {
    const uuid = deps.getTask(taskId)?.sessionUuid;
    const loc = uuid ? await deps.findSession(uuid) : null;
    if (!loc?.path) return false;
    const window = await readWindow(rangeReaderOf(deps, loc.path), loc.sizeBytes, Number.POSITIVE_INFINITY, deps.historyWindowBytes ?? HISTORY_TAIL_BYTES);
    return turnFinished(window.lines);
  } catch {
    return false;
  }
}

export class ChatContinues {
  /** The chats to continue, each with the reconnect's own look at a live earlier process. */
  private readonly pending = new Map<string, HeldBy | undefined>();

  constructor(private readonly record: () => ChatLiveRecord | null, private readonly flush: (limitMs: number) => Promise<boolean>) {}

  offer(taskId: string, heldBy?: HeldBy): void {
    this.pending.set(taskId, heldBy);
  }

  has(taskId: string): boolean {
    return this.pending.has(taskId);
  }

  /** The chat left the record: nothing waits for it. */
  forget(taskId: string): void {
    this.pending.delete(taskId);
  }

  /** No continue for this interruption: the token and the mark are used up. */
  drop(taskId: string): void {
    this.pending.delete(taskId);
    this.record()?.patch(taskId, { turn: undefined });
  }

  /** A start of this chat was refused: if it was to carry the continue, that was the one attempt. */
  refused(taskId: string, code: string): void {
    if (!this.pending.has(taskId)) return;
    this.drop(taskId);
    logNotContinued(taskId, recordReason(code));
  }

  /**
   * Directly before a start: a turn the log shows as ended is not continued. Returns the refusal when a start the user clicked
   * would resume a session that is still held; the automatic reconnect has waited for that itself.
   */
  async check(deps: LogDeps, taskId: string, cause?: StartCause): Promise<string | null> {
    if (!this.pending.has(taskId)) return null;
    if (cause !== "restart" && (await this.held(deps, taskId))) return "session_held_by_process";
    if (!(await lastTurnEnded(deps, taskId)) || !this.pending.has(taskId)) return null;
    this.drop(taskId);
    logNotContinued(taskId, "turn_finished");
    return null;
  }

  private async held(deps: LogDeps, taskId: string): Promise<boolean> {
    const uuid = deps.getTask(taskId)?.sessionUuid;
    const orphan = this.pending.get(taskId);
    try {
      return (uuid !== undefined && (await deps.sessionHeld(taskId, uuid))) || (orphan !== undefined && (await orphan()) !== null);
    } catch {
      return true; // no answer counts as held
    }
  }

  /** Before the spawn: the continue is counted on disk first; a start that cannot count it does not go on. */
  async prepare(e: Entry, start: ContinueStart): Promise<void> {
    const { taskId } = e;
    if (!start.continuation || !this.pending.has(taskId)) return;
    const was = this.record()?.snapshot().chats[taskId]?.continued ?? 0;
    this.record()?.patch(taskId, { continued: was + 1, turn: undefined });
    if (await this.flush(FLUSH_MS)) return;
    // Nothing goes out: the token is used up and the count taken back, or a later write would persist it.
    this.pending.delete(taskId);
    this.record()?.patch(taskId, { continued: was || undefined });
    logNotContinued(taskId, "count_not_recorded");
    if ((e.pendingSends ?? 0) === 0) throw new ChatRefusal("start_cancelled", "the continue could not be counted"); // a message that waits still gets its start
  }

  /** Right after ANY spawn, without an await: takes the token, and sends only for a marked start that no message waits for. */
  send(e: Entry, start: ContinueStart): void {
    if (!this.pending.delete(e.taskId)) return;
    if (!start.continuation || (e.pendingSends ?? 0) > 0) return logNotContinued(e.taskId, "user_message");
    if (e.session.isEnded) return logNotContinued(e.taskId, "write_failed");
    const line = e.session.msgs.add(CONTINUE_TEXT, [], undefined, true);
    try {
      writeLine(e, line);
    } catch {
      e.session.msgs.discardUnpublished();
      return logNotContinued(e.taskId, "write_failed");
    }
    if (e.session.isEnded) return;
    e.remoteStart = undefined; // a working chat now: switching Remote Control off must not end it
    console.log(JSON.stringify({ level: "info", message: "chat continued after restart", taskId: e.taskId }));
  }
}
