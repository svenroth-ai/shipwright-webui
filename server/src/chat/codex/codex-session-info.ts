/*
 * codex-session-info.ts — the Info panel of a Codex chat task (FR-01.86), in the shape a Claude task answers with.
 * Only what the chat's session holds: the model Codex named, the input tokens of its last answer, and the files of its
 * completed file changes. A file a shell command wrote is not known.
 */
import path from "node:path";

import type { ExternalTask } from "../../core/sdk-sessions-store.js";
import type { SessionInfo, SessionOutputFile } from "../../core/session-info/types.js";
import type { ChatSession } from "../chat-session.js";

const WRITES: Record<string, SessionOutputFile["tool"]> = { Write: "Write", Edit: "Edit", Rename: "Edit" };

export function codexSessionInfo(
  task: Pick<ExternalTask, "cwd" | "sessionUuid">,
  session: Pick<ChatSession, "items" | "driver"> | undefined,
): SessionInfo | null {
  const facts = session?.driver.facts?.();
  if (!session || !facts) return null;
  const outputs = new Map<string, SessionOutputFile>();
  for (const item of session.items) {
    if (item.kind !== "tool" || item.status !== "done" || typeof item.input.file_path !== "string") continue;
    // A rename is written "old -> new" (codex-changes.ts): the old file is gone.
    const [old, renamed] = item.name === "Rename" ? item.input.file_path.split(" -> ") : [];
    const file = path.resolve(task.cwd, renamed ?? item.input.file_path);
    if (old) outputs.delete(path.resolve(task.cwd, old));
    outputs.delete(file); // re-inserted below: the last write is the newest
    const tool = WRITES[item.name];
    if (tool) outputs.set(file, { path: file, tool, firstAt: null, lastAt: null, agentId: null });
  }
  // Nothing at all to say yet (a chat that never reached Codex) reads like a task with no session.
  if (facts.model === null && facts.tokens === null && outputs.size === 0) return null;
  return {
    sessionUuid: task.sessionUuid,
    context: { tokens: facts.tokens, model: facts.model, at: null, compactedSince: facts.compactedSince, tokensAfterCompaction: null },
    compaction: { count: 0, last: null },
    outputs: [...outputs.values()].reverse(),
    remoteControl: { active: false, onceEnabled: false, pid: null },
    subagents: [],
    scan: { truncated: false, scannedBytes: 0, sizeBytes: 0, outputsTruncated: 0, subagentsTruncated: 0 },
  };
}
