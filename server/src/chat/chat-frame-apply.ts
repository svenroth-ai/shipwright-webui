/*
 * chat-frame-apply.ts — the reference client of the chat frames (FR-01.86):
 * folds snapshot, item_added and item_updated into an item list. The tests use it
 * to prove that a snapshot equals the replay of every frame before it (AC-6); the
 * chat screen of a later unit follows the same rules.
 */
import type { ChatItem, ChatServerFrame } from "./chat-types.js";

export function applyFrame(items: ChatItem[], frame: ChatServerFrame): ChatItem[] {
  switch (frame.type) {
    case "snapshot":
      return structuredClone(frame.items);
    case "item_added":
      return [...items, structuredClone(frame.item)];
    case "item_updated":
      return items.map((i) => {
        if (i.id !== frame.id) return i;
        const next = { ...i, ...(frame.patch ?? {}) } as ChatItem;
        if (frame.appendText !== undefined && (next.kind === "assistant_text" || next.kind === "thinking")) next.text += frame.appendText;
        return next;
      });
    default:
      return items;
  }
}
