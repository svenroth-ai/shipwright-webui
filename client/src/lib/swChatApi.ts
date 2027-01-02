/*
 * What the chat frame of a Shipwright 2.0 change shows (server `core/sw-chat.ts`):
 * step lines, and the change's open entries as the Inbox lists them.
 */
import { EXTERNAL_API, httpJson } from "./externalApi";
import type { SwQuestionInboxItem } from "./inboxItemTypes";
import type { ChatItem } from "../types/chatWire";

export type SwChatItem = ChatItem & { /** What a tool step was run on. */ target?: string; /** A notice's tooltip (a digest its row does not show). */ title?: string };

/** An operator message of the turn output (server `core/sw-chat.ts`). */
export interface SwOperatorMessage {
  number: number;
  messageId?: string;
  text?: string;
  reply?: string;
}

/** A message of the core's `waiting_messages` (server `core/sw-waiting.ts`). */
export interface SwWaitingMessage {
  messageId: string;
  time?: number;
  text?: string;
}

export interface SwChatFrame {
  /** What the core says waits; absent where its status does not list it. */
  waiting?: SwWaitingMessage[];
  /** When the status read behind `waiting` began (server clock). */
  waitingAt?: number;
  /** The operator messages the turn output holds. */
  messages?: SwOperatorMessage[];
  items: SwChatItem[];
  /** The step a run works on now. */
  working?: string;
  /** No run works and the change stands on a stop (status `run_active`, `next_step`). */
  stopped?: boolean;
  /** No run works on the change. */
  idle?: boolean;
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
