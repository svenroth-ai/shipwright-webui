/*
 * What the chat frame of a Shipwright 2.0 change shows (server `core/sw-chat.ts`):
 * step lines, and the change's open entries as the Inbox lists them.
 */
import { EXTERNAL_API, httpJson } from "./externalApi";
import type { SwOperatorMessage } from "../components/chat/swChatItems";
import type { SwQuestionInboxItem } from "./inboxItemTypes";
import type { ChatItem } from "../types/chatWire";

export type SwChatItem = ChatItem & { /** What a tool step was run on. */ target?: string };

export interface SwChatFrame {
  /** The operator messages the turn output holds. */
  messages?: SwOperatorMessage[];
  items: SwChatItem[];
  /** The step a run works on now. */
  working?: string;
  entries: SwQuestionInboxItem[];
  /** The chat of the change's session is mounted around these. */
  live?: boolean;
  /** The change is not read yet. */
  pending?: boolean;
}

export const swChatKey = (taskId: string) => ["sw-chat", taskId] as const;

export function fetchSwChatFrame(taskId: string): Promise<SwChatFrame> {
  return httpJson<SwChatFrame>(`${EXTERNAL_API}/tasks/${encodeURIComponent(taskId)}/sw-chat`);
}
