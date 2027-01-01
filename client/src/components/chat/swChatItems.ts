/*
 * swChatItems.ts — what the chat of a Shipwright 2.0 change shows as the operator's (FR-01.86). In its session the
 * loop alone writes user prompts, so none of them is his bubble, whatever it reads. His messages are the ones the
 * turn output names, what the core says waits, and what was sent here and is neither yet. Pure.
 */
import type { SwOperatorMessage, SwWaitingMessage } from "../../lib/swChatApi";
import type { ChatItem } from "../../types/chatWire";

/** The bubble of a message sent here (server `chat/chat-sw-id.ts`). */
export const SW_SENT_ID = "sw-message-";
export const SW_UNAVAILABLE_TEXT = "The text of this message is not available on this machine.";

const ATTACHED = /^\[Attached image: (.+)\]$/;
const baseName = (path: string): string => path.replace(/^.*[\\/]/, "");

type User = Extract<ChatItem, { kind: "user" }>;

function parts(message: string): { text: string; images: string[] } {
  const lines = message.split("\n");
  const images: string[] = [];
  for (let m = ATTACHED.exec(lines.at(-1) ?? ""); m; m = ATTACHED.exec(lines.at(-1) ?? "")) {
    images.unshift(baseName(m[1]!));
    lines.pop();
  }
  return { text: lines.join("\n").trim(), images };
}

/** How often the prompt carries this message: its text on lines of its own, or for pictures alone their names. */
function carries(prompt: User, text: string, images: string[]): number {
  if (text === "") return images.length > 0 && images.every((n) => prompt.images?.includes(n) || prompt.text.includes(n)) ? 1 : 0;
  const whole = `\n${prompt.text}\n\n`;
  return Math.max(whole.split(`\n${text}\n\n`).length - 1, 0);
}

/**
 * `lists`: the older pages and the current items, in order. Each operator message stands where its prompt stood,
 * else at the end of the step the author answered it in, else at the end. None is dropped. What the core lists as
 * waiting, and the turn output does not name, stands last in the core's order, marked; the identifier makes it one
 * bubble with what was sent here. A bubble sent before the list was read (`at`) and not in it waits no more.
 */
export function swChatItems(lists: ChatItem[][], messages: SwOperatorMessage[] = [], waiting?: SwWaitingMessage[], at?: number): ChatItem[][] {
  const named = new Set(messages.flatMap((m) => (m.messageId ? [`${SW_SENT_ID}${m.messageId}`] : [])));
  const all = lists.flat();
  const prompts = all.filter((i): i is User => i.kind === "user" && !i.id.startsWith(SW_SENT_ID));
  const after = new Map<string, ChatItem[]>(); // by the id of the item the bubbles follow or replace
  const rest: ChatItem[] = [];
  const taken = new Map<string, number>();
  let from = 0;
  for (const message of [...messages].sort((a, b) => a.number - b.number)) {
    const { text, images } = message.text === undefined ? { text: "", images: [] } : parts(message.text);
    let anchor: ChatItem | undefined;
    for (let p = from; message.text !== undefined && p < prompts.length; p++) {
      const key = `${prompts[p]!.id}\u0000${text}\u0000${images.join()}`;
      if (carries(prompts[p]!, text, images) <= (taken.get(key) ?? 0)) continue;
      taken.set(key, (taken.get(key) ?? 0) + 1);
      anchor = prompts[p];
      from = p;
      break;
    }
    if (!anchor && message.reply) {
      const said = all.findIndex((i) => i.kind === "assistant_text" && i.text === message.reply);
      if (said >= 0) {
        const next = all.findIndex((i, at) => at > said && i.kind === "user");
        anchor = all[(next < 0 ? all.length : next) - 1];
      }
    }
    // Where the turn output has no text, the bubble sent from here still has it.
    const sent = message.text === undefined ? all.find((i): i is User => i.kind === "user" && i.id === `${SW_SENT_ID}${message.messageId}`) : undefined;
    const own: User = {
      kind: "user",
      id: message.messageId ? `${SW_SENT_ID}${message.messageId}` : `sw-entry-${message.number}`,
      text: message.text === undefined ? (sent?.text ?? SW_UNAVAILABLE_TEXT) : text,
      ts: anchor?.kind === "user" ? anchor.ts : 0,
      ...(sent?.images ? { images: sent.images } : images.length ? { images } : {}),
    };
    if (anchor) after.set(anchor.id, [...(after.get(anchor.id) ?? []), own]);
    else rest.push(own);
  }
  const held = (waiting ?? []).filter((m) => !named.has(`${SW_SENT_ID}${m.messageId}`));
  const heldIds = new Set(held.map((m) => `${SW_SENT_ID}${m.messageId}`));
  const marked = held.map((m): User => {
    const id = `${SW_SENT_ID}${m.messageId}`;
    const sent = all.find((i): i is User => i.kind === "user" && i.id === id);
    const own = m.text === undefined ? undefined : parts(m.text);
    const images = sent?.images ?? own?.images;
    return { kind: "user", id, text: own?.text ?? sent?.text ?? SW_UNAVAILABLE_TEXT, ts: sent?.ts ?? m.time ?? 0, queued: true, ...(images?.length ? { images } : {}) };
  });
  const shown = lists.map((list) =>
    list.flatMap((item): ChatItem[] => {
      const here = after.get(item.id) ?? [];
      // A prompt goes; a sent bubble the turn output names stands at its place instead.
      const gone = item.kind === "user" && (!item.id.startsWith(SW_SENT_ID) || named.has(item.id) || heldIds.has(item.id));
      if (gone) return here;
      // Sent here and not listed by a read made since: the core no longer has it waiting.
      const taken = waiting !== undefined && at !== undefined && item.kind === "user" && item.queued === true && item.ts <= at;
      return [taken ? { ...item, queued: false } : item, ...here];
    }),
  );
  // What found no place stands before what still waits.
  const last = shown.at(-1) ?? [];
  const pending = last.findIndex((i) => i.kind === "user" && i.queued); // sent here, not listed yet: the newest
  last.splice(pending < 0 ? last.length : pending, 0, ...rest, ...marked);
  return shown.length ? shown : [last];
}
