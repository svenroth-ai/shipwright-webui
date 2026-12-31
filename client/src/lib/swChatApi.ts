/*
 * What the chat frame of a Shipwright 2.0 change shows (server `core/sw-chat.ts`):
 * step lines, and the change's open entries as the Inbox lists them; and the
 * message field's send.
 */
import { EXTERNAL_API, httpJson } from "./externalApi";
import type { SwQuestionInboxItem } from "./inboxItemTypes";
import { swRefusalWords } from "./swRefusal";
import type { ChatItem } from "../types/chatWire";

export type SwChatItem = ChatItem & { /** What a tool step was run on. */ target?: string };

export interface SwChatFrame {
  items: SwChatItem[];
  /** The step a run works on now. */
  working?: string;
  /** Why no message can be given now. */
  locked?: string;
  entries: SwQuestionInboxItem[];
}

export const swChatKey = (taskId: string) => ["sw-chat", taskId] as const;

export function fetchSwChatFrame(taskId: string): Promise<SwChatFrame> {
  return httpJson<SwChatFrame>(`${EXTERNAL_API}/tasks/${encodeURIComponent(taskId)}/sw-chat`);
}

/** A message for the author of the change; resolves with `sw`'s sentence, rejects with its refusal. */
export async function sendSwMessage(taskId: string, text: string): Promise<string> {
  const [, project, change] = taskId.split(":").map(encodeURIComponent);
  const res = await fetch(`${EXTERNAL_API}/projects/${project}/sw-changes/${change}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  const answer = (await res.json().catch(() => null)) as { message?: string; error?: string; reason?: string } | null;
  if (!res.ok) throw new Error(swRefusalWords(answer?.error, answer?.reason) ?? answer?.error ?? `HTTP ${res.status}`);
  return answer?.message ?? "";
}
