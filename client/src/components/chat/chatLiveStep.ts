/*
 * chatLiveStep — the one step the status line names while a turn runs (FR-01.86, R-7).
 *
 * Derived on the client from items the model already has: the compaction first, then the LAST tool
 * that is running and is not an agent or a shell (those belong to the strip of running agents), then
 * a thinking block that is not done and has no text yet (its text shows as a reply), then the CLI's own activity text, else a plain "Working".
 * The words of a tool come from chatToolSummary, so the line and the finished step agree. Pure.
 */
import type { ChatItem } from "../../types/chatWire";
import { CARD_TOOLS, liveToolLine } from "./chatToolSummary";

export const COMPACTING_TEXT = "Compacting the conversation";

export function liveStep(items: ChatItem[], activity: string | null | undefined, compacting: boolean | undefined): string {
  if (compacting) return COMPACTING_TEXT;
  let thinking = false;
  for (let n = items.length - 1; n >= 0; n--) {
    const i = items[n]!;
    if (i.kind === "tool" && i.status === "running" && i.task === undefined && !CARD_TOOLS.has(i.name)) return liveToolLine(i); // a running tool wins over any thinking
    if (i.kind === "thinking" && !i.done && i.text === "") thinking = true;
    if (i.kind === "user" && i.queued !== true && i.remote !== true && i.takenBack === undefined) break; // nothing earlier than the message this turn answers (a queued or remote one does not start it)
  }
  if (thinking) return "Thinking";
  return activity ? activity : "Working";
}

/** The turn waits for the user: an open question or plan card in the current turn (a queued or remote message after it does not change that). */
export function waitsForCard(items: ChatItem[]): boolean {
  for (let n = items.length - 1; n >= 0; n--) {
    const i = items[n]!;
    if ((i.kind === "question" || i.kind === "plan") && i.state === "pending") return true;
    if (i.kind === "user" && i.queued !== true && i.remote !== true && i.takenBack === undefined) return false;
  }
  return false;
}

/** "m:ss" of an elapsed time (minutes are not capped: 75 minutes read 75:00). */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
