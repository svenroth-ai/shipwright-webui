/*
 * swChat.ts — what the chat of a Shipwright 2.0 change reads differently (FR-01.86). Its session holds the prompts
 * `sw` wrote for each step; they are not the operator's words. A prompt is left out (the step shows as its step
 * line) and the operator messages it carried stand as his own bubbles, once each.
 */
import { createContext } from "react";

import type { ChatItem } from "../../types/chatWire";

export const SW_WAITING_TEXT = "Waiting for the next step";
export const SW_MODEL_LINE = "The change's settings decide the model of a step.";
/** What the waiting line under a message says. */
export const QueuedTextContext = createContext("Waiting for Claude to finish");

const PROMPT = /^Read \S+\. Execute only \S+ for change \S+\. Target: /;
const HEAD = /\n\nMessage \d+ \((\d+) characters\):\n/g;
const ATTACHED = /^\[Attached image: (.+)\]$/;
const SENT_ID = "sw-message-";

type User = Extract<ChatItem, { kind: "user" }>;

/** The operator messages a step prompt carries, each cut at the length the prompt names. */
function messagesOf(prompt: string): string[] {
  const at = prompt.indexOf("\n\nOperator messages for this turn");
  if (at < 0) return [];
  const out: string[] = [];
  HEAD.lastIndex = at;
  for (let head = HEAD.exec(prompt); head; head = HEAD.exec(prompt)) {
    const text = Array.from(prompt.slice(HEAD.lastIndex)).slice(0, Number(head[1])).join("");
    out.push(text);
    HEAD.lastIndex += text.length;
  }
  return out;
}

function withImages(message: string): { text: string; images: string[] } {
  const lines = message.split("\n");
  const images: string[] = [];
  for (let m = ATTACHED.exec(lines.at(-1) ?? ""); m; m = ATTACHED.exec(lines.at(-1) ?? "")) {
    images.unshift(m[1]!.replace(/^.*[\\/]/, ""));
    lines.pop();
  }
  return { text: lines.join("\n").trim(), images };
}

const signature = (text: string, images: string[] = []): string => `${text}\u0000${images.join()}`;

/** `shown`: the bubbles the page already has from sending, which a prompt must not repeat. */
export function swChatItems(items: ChatItem[], all: ChatItem[] = items): ChatItem[] {
  const shown = new Map<string, number>();
  for (const i of all) if (i.kind === "user" && i.id.startsWith(SENT_ID)) shown.set(signature(i.text, i.images), (shown.get(signature(i.text, i.images)) ?? 0) + 1);
  return items.flatMap((item): ChatItem[] => {
    if (item.kind !== "user" || !PROMPT.test(item.text)) return [item];
    return messagesOf(item.text).flatMap((message, n): ChatItem[] => {
      const { text, images } = withImages(message);
      const key = signature(text, images);
      const left = shown.get(key) ?? 0;
      if (left > 0) { shown.set(key, left - 1); return []; }
      const own: User = { kind: "user", id: `${item.id}-m${n}`, text, ts: item.ts, ...(images.length ? { images } : {}) };
      return [own];
    });
  });
}
