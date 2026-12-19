/*
 * external/_shared/live-chat.ts — the `liveChat` overlay on task reads
 * (FR-01.86, E-5): true while a chat child runs (or is starting) for the task.
 * Response-only, never persisted, same shape of idea as `liveSession`. Lives in
 * its own file because helpers.ts is at its size ceiling.
 */
import { chatSessionRefusal } from "../../chat/chat-registry.js";

export function liveChatOf(taskId: string): boolean {
  return chatSessionRefusal(taskId) !== null;
}
