/*
 * chat-ended-hint.ts - why a chat was ended from outside, remembered per task so the page still says so (FR-01.86, AC-2).
 *
 * A chat ended to make room or for being idle is discarded, and the next page gets a new entry seeded from the session file:
 * without this the reason would be gone the moment the page reconnects. Only these two reasons are kept; an end for any other
 * reason (or a spawn for the task) forgets it. Held in memory only: it does not survive a server restart.
 */
import { endText } from "./chat-end-text.js";
import type { KeptMessages } from "./chat-take-back.js";
import type { ChatEndReason, ChatItem } from "./chat-types.js";

export const ENDED_HINT_ID = "h-ended";

const KEPT: Partial<Record<ChatEndReason, string>> = {
  made_room: endText("made_room"),
  idle_timeout: `${endText("idle_timeout")} Send a message to continue.`,
};

export class EndedHints {
  private readonly byTask = new Map<string, string>();
  private readonly kept = new Map<string, KeptMessages>();

  /** The "Not sent" messages of a task: they also outlive the chat entry, whatever ended it. In memory only. */
  keptOf(taskId: string): KeptMessages {
    let m = this.kept.get(taskId);
    if (!m) this.kept.set(taskId, (m = new Map()));
    return m;
  }

  /** An end of the chat of `taskId`: keeps the reason when it is one the operator should still see, forgets any earlier one otherwise. */
  note(taskId: string, reason: ChatEndReason): void {
    const text = KEPT[reason];
    if (text) this.byTask.set(taskId, text);
    else this.byTask.delete(taskId);
  }

  /** A chat process was spawned for the task: the conversation continues, the hint has done its job. */
  forget(taskId: string): void { this.byTask.delete(taskId); }

  /** The notice a new entry of the task appends to what it seeds, or null. */
  itemOf(taskId: string): ChatItem | null {
    const text = this.byTask.get(taskId);
    return text ? { kind: "notice", id: ENDED_HINT_ID, text, level: "info" } : null;
  }
}
