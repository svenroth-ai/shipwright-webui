/*
 * sw-chat-turns.ts — the author's kept entries as chat items: a message as a reply, a tool as a step,
 * a message of the operator as the operator's own.
 * They stand in ONE block after the step lines, in their own order, each group under its step's name:
 * an entry names its step but no run, so placing it under one of several lines of that step could be wrong.
 */

import type { ChatItem } from "../chat/chat-types.js";
import type { SwTurns } from "./sw-turns.js";

export type SwChatItem =
  | Extract<ChatItem, { kind: "notice" | "assistant_text" | "user" }>
  /** `target`: the frame puts it where the chat shows a tool's file or command. `groupKey`: names a group of steps. */
  | (Extract<ChatItem, { kind: "tool" }> & { target?: string; groupKey?: string });

export const SW_MESSAGE_UNAVAILABLE = "A message of yours was given here; its text is not on this machine.";

/** A step's name as the step lines write it: "Implement:". */
export const swStepName = (step: string): string => `${step.charAt(0).toUpperCase()}${step.slice(1)}:`;

/**
 * The ids stay as the kept window moves on: an entry is named by its number, what stands first in the block has a
 * fixed id, and a group of tool steps carries the number its first step had (`groupKey`). So the reader keeps
 * place, open group and opened step.
 */
export function swTurnItems({ entries, error }: SwTurns, earlier: string): SwChatItem[] {
  const items: SwChatItem[] = [];
  let step: string | null = null;
  let previous = 0;
  for (const entry of entries) {
    if (entry.number !== previous + 1) {
      items.push({ kind: "notice", id: items.length ? `sw-turn-gap-${entry.number}` : "sw-turn-earlier", level: "info", text: earlier });
    }
    previous = entry.number;
    if (entry.kind === "other") continue;
    if (entry.step !== step) {
      const first = step === null;
      step = entry.step;
      items.push({ kind: "notice", id: first ? "sw-turn-step-first" : `sw-turn-step-${entry.number}`, level: "info", text: swStepName(step) });
    }
    if (entry.kind === "operator_message") {
      const id = `sw-turn-${entry.number}`;
      items.push(entry.text === undefined
        ? { kind: "notice", id, level: "info", text: SW_MESSAGE_UNAVAILABLE }
        : { kind: "user", id, text: entry.text, ts: 0 });
    } else if (entry.kind === "message") {
      items.push({ kind: "assistant_text", id: `sw-turn-${entry.number}`, text: entry.text!, done: true, ...(entry.truncated ? { truncated: true } : {}) });
    } else {
      const first = items.at(-1)?.kind !== "tool";
      // No result is exported: the step detail says so instead of showing an empty one.
      const tool = {
        kind: "tool" as const, id: `sw-turn-${entry.number}`, name: entry.tool!, input: {}, status: "done" as const, resultMissing: true,
        ...(first ? { groupKey: `sw-turn-group-${entry.group ?? entry.number}` } : {}),
      };
      items.push(entry.target ? { ...tool, target: entry.target } : tool);
    }
  }
  if (error) items.push({ kind: "notice", id: "sw-turns-failed", level: "warn", text: `Author output could not be read: ${error}` });
  return items;
}
