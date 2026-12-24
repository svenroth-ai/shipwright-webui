/*
 * chat-continue.ts — a turn that a restart cut off continues by itself, once (FR-01.86). The reconnect at start offers a
 * one-shot token per chat whose record says a turn was running; whichever start the chat gets first takes it:
 *   - only a start made for that purpose alone (the reconnect, "Connect now") sends the fixed message, and only when no
 *     message of the user waits for that start: the user's message wins;
 *   - the count of continues in a row is on disk BEFORE the message goes out, or a turn that restarts the server would be
 *     continued without end;
 *   - directly before the start the end of the session log is read once: a turn that visibly ended is not continued.
 * A refusal, a skipped round or a veto takes the token and the mark: one attempt per interruption, never a second one.
 * The log line holds the task id only.
 */
import type { ChatDeps } from "./chat-deps.js";
import { CONTINUE_TEXT } from "./chat-continue-text.js";
import { turnFinished } from "./chat-history.js";
import { rangeReaderOf, readWindow } from "./chat-history-window.js";
import { HISTORY_TAIL_BYTES } from "./chat-history-load.js";
import type { ChatLiveRecord } from "./chat-live-record.js";
import { writeLine, type Entry } from "./chat-manager-entry.js";
import { ChatRefusal } from "./chat-types.js";

export const MAX_AUTO_CONTINUES = 2;
const FLUSH_MS = 2_000;

type LogDeps = Pick<ChatDeps, "getTask" | "findSession" | "readTail" | "historyWindowBytes">;

export const logNotContinued = (taskId: string, reason: string): void => console.log(JSON.stringify({ level: "info", message: "chat not continued after restart", taskId, reason }));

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
  private readonly pending = new Set<string>();

  constructor(private readonly record: () => ChatLiveRecord | null, private readonly flush: (limitMs: number) => Promise<boolean>) {}

  offer(taskId: string): void {
    this.pending.add(taskId);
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
  refused(taskId: string): void {
    if (this.pending.has(taskId)) this.drop(taskId);
  }

  /** Directly before a start: a turn the log shows as ended is not continued. */
  async check(deps: LogDeps, taskId: string): Promise<void> {
    if (!this.pending.has(taskId) || !(await lastTurnEnded(deps, taskId)) || !this.pending.has(taskId)) return;
    this.drop(taskId);
    logNotContinued(taskId, "turn_finished");
  }

  /** Before the spawn: the continue is counted on disk first; a start that cannot count it does not go on. */
  async prepare(taskId: string): Promise<void> {
    if (!this.pending.has(taskId)) return;
    const was = this.record()?.snapshot().chats[taskId]?.continued ?? 0;
    this.record()?.patch(taskId, { continued: was + 1, turn: undefined });
    if (await this.flush(FLUSH_MS)) return;
    logNotContinued(taskId, "count_not_recorded");
    throw new ChatRefusal("start_cancelled", "the continue could not be counted");
  }

  /** Right after ANY spawn, without an await: takes the token, and sends only when this start was made for the continue alone. */
  send(e: Entry, own: boolean): void {
    if (!this.pending.delete(e.taskId) || !own || (e.pendingSends ?? 0) > 0 || e.session.isEnded) return;
    const line = e.session.msgs.add(CONTINUE_TEXT, [], undefined, true);
    try {
      writeLine(e, line);
    } catch {
      return; // writeLine ended the session, which hides the unconfirmed line (chat-user-messages.ts); a later fault does the same
    }
    if (e.session.isEnded) return;
    e.remoteStart = undefined; // a working chat now: switching Remote Control off must not end it
    console.log(JSON.stringify({ level: "info", message: "chat continued after restart", taskId: e.taskId }));
  }
}
