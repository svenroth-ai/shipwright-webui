/*
 * chat-thread-id.ts — the task's `threadId`, as a chat's client assigned it (FR-01.86, chat-handshake.ts).
 */
import type { SdkSessionsStore } from "../core/sdk-sessions-store.js";

/**
 * Written only while the task has none, like the observer's discovery (core/codex-task-observer.ts): an id that is
 * there may be a terminal's thread. Answers the id the task has afterwards.
 */
export async function saveThreadId(store: Pick<SdkSessionsStore, "get" | "persist">, taskId: string, threadId: string): Promise<string> {
  await store.persist((sessions) => {
    const row = sessions.get(taskId);
    if (row && !row.threadId) row.threadId = threadId;
  });
  return store.get(taskId)?.threadId ?? threadId;
}
