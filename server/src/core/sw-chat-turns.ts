/*
 * sw-chat-turns.ts — the author's kept entries as chat items: a message as a reply, a tool as a step.
 * They stand in ONE block after the step lines, in their own order, each group under its step's name:
 * an entry names its step but no run, so placing it under one of several lines of that step could be wrong.
 */

import type { ChatItem } from "../chat/chat-types.js";
import type { SwTurns } from "./sw-turns.js";

export type SwChatItem =
  | Extract<ChatItem, { kind: "notice" | "assistant_text" }>
  /** `target`: the frame puts it where the chat shows a tool's file or command. */
  | (Extract<ChatItem, { kind: "tool" }> & { target?: string });

export function swTurnItems({ entries, error }: SwTurns, earlier: string): SwChatItem[] {
  const items: SwChatItem[] = [];
  let step: string | null = null;
  let previous = 0;
  for (const entry of entries) {
    if (entry.number !== previous + 1) items.push({ kind: "notice", id: `sw-turn-gap-${entry.number}`, level: "info", text: earlier });
    previous = entry.number;
    if (entry.kind === "other") continue;
    if (entry.step !== step) {
      step = entry.step;
      const name = step.charAt(0).toUpperCase() + step.slice(1);
      items.push({ kind: "notice", id: `sw-turn-step-${entry.number}`, level: "info", text: name });
    }
    const id = `sw-turn-${entry.number}`;
    if (entry.kind === "message") {
      items.push({ kind: "assistant_text", id, text: entry.text!, done: true, ...(entry.truncated ? { truncated: true } : {}) });
    } else {
      // No result is exported: the step detail says so instead of showing an empty one.
      const tool = { kind: "tool" as const, id, name: entry.tool!, input: {}, status: "done" as const, resultMissing: true };
      items.push(entry.target ? { ...tool, target: entry.target } : tool);
    }
  }
  if (error) items.push({ kind: "notice", id: "sw-turns-failed", level: "warn", text: `Author output could not be read: ${error}` });
  return items;
}
