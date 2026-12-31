/*
 * chatGroups — the feed's rows from the item list (FR-01.86, AC-2, AC-3, AC-4).
 *
 * Text and user items stand alone. Everything Claude does between two replies (thinking, tool
 * calls and DECIDED requests) is one activity group. A thinking step that carries TEXT is text Claude
 * wrote for the user between two tool calls: it stands alone like a reply (operator decision,
 * iterate-2026-12-24-chat-interim-text). A pending permission is not in the feed (it is
 * the card above the message field); a pending question or plan is an inline card and breaks the
 * group. A send step whose files are known has a row of their own right after its group, which it closes: the
 * files stay on screen while the next step runs. Pure.
 */
import type { ChatItem } from "../../types/chatWire";

type Of<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

export type FeedRow =
  | { type: "user"; key: string; item: Of<"user"> }
  | { type: "text"; key: string; item: Of<"assistant_text"> | Of<"thinking"> }
  | { type: "notice"; key: string; item: Of<"notice"> }
  | { type: "activity"; key: string; items: ChatItem[] }
  | { type: "sent"; key: string; item: Of<"tool"> }
  | { type: "question"; key: string; item: Of<"question"> }
  | { type: "plan"; key: string; item: Of<"plan"> };

export const isPendingRequest = (i: ChatItem): boolean => (i.kind === "permission" || i.kind === "question" || i.kind === "plan") && i.state === "pending";

export function buildFeed(items: ChatItem[]): FeedRow[] {
  const rows: FeedRow[] = [];
  let group: ChatItem[] | null = null;
  const close = (): void => { group = null; };
  for (const item of items) {
    switch (item.kind) {
      case "user":
        if (item.takenBack === "hidden") break; // taken back: it never ran
        close(); rows.push({ type: "user", key: item.id, item }); break;
      case "assistant_text":
        if (item.text === "" && !item.done) break; // an empty block that has not started yet
        close(); rows.push({ type: "text", key: item.id, item }); break;
      case "notice": close(); rows.push({ type: "notice", key: item.id, item }); break;
      case "permission":
        if (item.state === "pending") break;
        if (group) group.push(item); else { group = [item]; rows.push({ type: "activity", key: item.id, items: group }); }
        break;
      case "question":
      case "plan":
        if (item.state === "pending") { close(); rows.push({ type: item.kind, key: item.id, item } as FeedRow); break; }
        if (group) group.push(item); else { group = [item]; rows.push({ type: "activity", key: item.id, items: group }); }
        break;
      case "thinking":
        if (item.text !== "") { close(); rows.push({ type: "text", key: item.id, item }); break; }
        if (group) group.push(item); else { group = [item]; rows.push({ type: "activity", key: item.id, items: group }); }
        break;
      case "tool":
        // A 2.0 group names itself (`groupKey`): its first step can leave the kept window.
        if (group) group.push(item); else { group = [item]; rows.push({ type: "activity", key: "groupKey" in item ? String(item.groupKey) : item.id, items: group }); }
        if (item.sent && item.sent.length > 0) { close(); rows.push({ type: "sent", key: `sent:${item.id}`, item }); }
        break;
    }
  }
  return rows;
}

/** The oldest pending permission: exactly one card shows above the field at a time (AC-3). */
export function pendingPermission(items: ChatItem[]): Of<"permission"> | undefined {
  return items.find((i): i is Of<"permission"> => i.kind === "permission" && i.state === "pending");
}
