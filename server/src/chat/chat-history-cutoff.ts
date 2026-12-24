/*
 * chat-history-cutoff.ts — is the last turn of a conversation read from the session file cut off (FR-01.86)?
 * The history builder (chat-history.ts) tells it what it reads, in file order. Cut off is: a step without a result or
 * without a reply to it, or a message of the user that nothing answered, unless Claude ended the turn itself.
 */
import type { ChatItem } from "./chat-types.js";

export const COMPACTED_TEXT = "Conversation compacted"; // the live notice of chat-reducer.ts

/** The stop reasons with which Claude ends a turn itself. */
const TURN_ENDS = ["end_turn", "stop_sequence"];

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export class CutOffState {
  private unreplied = false; // a step's result stands there and Claude has said or done nothing since
  private unrepliedBeforeUser = false;
  private ended = false; // the latest assistant line of the main chain ended the turn
  private endedBeforeUser = false;
  private userStopped = false; // the latest thing in the turn is the user's stop
  private userStoppedBeforeUser = false;
  private endedId = ""; // the message that ended it: its other blocks come one line each
  private readonly local = new Set<number>(); // indexes of the user items that are a local command which printed

  constructor(private readonly items: readonly ChatItem[]) {}

  /** A message of the user is about to be added. */
  userAdded(): void {
    this.unrepliedBeforeUser = this.unreplied;
    this.endedBeforeUser = this.ended;
    this.userStoppedBeforeUser = this.userStopped;
    this.userStopped = false;
    this.unreplied = false;
    this.ended = false;
  }

  /** A local command printed something: it is answered, and it leaves the turn around it as it was. */
  localOutput(): void {
    let i = this.items.length - 1;
    while (this.items[i]?.kind === "notice") i--;
    if (this.items[i]?.kind !== "user") return;
    this.local.add(i);
    this.unreplied ||= this.unrepliedBeforeUser; // a step's result may have come in between
    this.ended ||= this.endedBeforeUser;
    this.userStopped ||= this.userStoppedBeforeUser;
  }

  toolResult(): void {
    this.unreplied = true;
    this.ended = false;
    this.userStopped = false;
  }

  /** The user stopped the turn (that reads as its own notice): no result is waiting any more. */
  stopped(): void {
    this.unreplied = false;
    this.userStopped = true;
  }

  /** Positive evidence that the last turn ended: Claude ended it, or the user stopped it. */
  get finished(): boolean { return this.ended || this.userStopped; }

  /**
   * One assistant line. The latest one decides whether the turn has ended: Claude goes on after `end_turn` without a
   * message of the user (a background task's notice), and then a step or thinking is all there is so far.
   * Not seen: a thinking-only continuation after a turn that ended in text with a null stop reason, or after a stop by
   * the user, reads as finished (no line, never a false one).
   */
  assistantLine(message: Rec | undefined): void {
    this.userStopped = false;
    const content = message?.content;
    const blocks = Array.isArray(content) ? content.filter(isRec) : [];
    const calls = blocks.some((b) => b.type === "tool_use");
    const answers = typeof content === "string" || calls || blocks.some((b) => b.type === "text");
    const stop = str(message?.stop_reason);
    const id = str(message?.id);
    if (TURN_ENDS.includes(stop)) {
      this.ended = true;
      this.endedId = id;
      this.unreplied = false;
      return;
    }
    if (answers) this.unreplied = false;
    if (!this.ended || !(calls || stop !== "" || id === "" || id !== this.endedId)) return;
    this.ended = false;
    if (!answers) this.unreplied = true;
  }

  /** Asked before the calls without a result are settled. */
  isCutOff(): boolean {
    return !this.ended && (this.lastTurnOpen() || this.unreplied);
  }

  private lastTurnOpen(): boolean {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      if (item.kind === "thinking") continue; // thinking alone is no answer
      if (item.kind === "tool") { if (item.status === "running") return true; continue; }
      if (item.kind === "notice" && item.text === COMPACTED_TEXT) continue; // a compaction is no answer either
      if (item.kind === "user" && this.local.has(i)) continue; // a local command says nothing about the turn around it
      // A message with a step after it is not judged here (`unreplied` is).
      return item.kind === "user" && !this.items.slice(i + 1).some((x) => x.kind === "tool");
    }
    return false;
  }
}
