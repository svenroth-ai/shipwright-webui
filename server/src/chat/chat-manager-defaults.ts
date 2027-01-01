/*
 * chat-manager-defaults.ts — which chats a newly saved default model reaches (FR-01.86). Split out of chat-manager.ts.
 */
import { isConversationKey } from "./assistant-conversation.js";
import type { ChatDeps } from "./chat-deps.js";
import { isLiveEntry, type Entry } from "./chat-manager-entry.js";
import { isSwChatId } from "./chat-sw.js";

/** Every open Claude chat without a process takes the saved default; its own choice or confirmed model stays (chat-session.ts). */
export async function refreshDefaults(deps: ChatDeps, entries: Map<string, Entry>): Promise<void> {
  const prefs = await deps.chatDefaults?.().catch(() => undefined);
  if (!prefs) return;
  for (const e of entries.values()) {
    // A 2.0 chat stays on "Default" and each step reads it anew.
    if (isConversationKey(e.taskId) || isSwChatId(e.taskId) || isLiveEntry(e) || e.session.isEnded || e.session.driver.client !== "claude") continue;
    e.session.applyDefaults(prefs);
  }
}
