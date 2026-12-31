/*
 * codex-items.ts — a Codex `ThreadItem` as the chat's items (FR-01.86): the same kinds a Claude chat shows. Used
 * for the live stream (codex-reader.ts) and for a stored thread (codex-history.ts).
 */
import { CHAT_LIMITS, clipBytes } from "../chat-limits.js";
import type { ChatItem } from "../chat-types.js";
import { changePath, changeTool, fileChanges } from "./codex-changes.js";
import { isObject, text, type Json } from "./codex-rpc.js";

const joined = (x: unknown): string => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string").join("\n\n") : "");

const tool = (id: string, name: string, input: Json, failed: boolean, output: string | null, running: boolean): ChatItem => {
  const clipped = output === null ? null : clipBytes(output, CHAT_LIMITS.toolResultBytes);
  return {
    kind: "tool", id, name, input, status: running ? "running" : failed ? "error" : "done",
    ...(clipped ? { result: clipped.text, ...(clipped.truncated ? { truncated: true } : {}) } : {}),
  };
};

/** The text a user message carried. */
export const userText = (item: Json): string =>
  (Array.isArray(item.content) ? item.content : []).map((c) => (isObject(c) && c.type === "text" ? (text(c.text) ?? "") : "")).join("");

/** The chat items of one finished or started thread item; none for a kind the chat does not show. */
export function chatItemsOf(item: Json, ts: number): ChatItem[] {
  const id = text(item.id) ?? "";
  const running = item.status === "inProgress";
  const failed = item.status === "failed" || item.status === "declined";
  switch (item.type) {
    case "userMessage": return [{ kind: "user", id, text: userText(item).slice(0, CHAT_LIMITS.textChars), ts }];
    case "agentMessage": return [{ kind: "assistant_text", id, text: text(item.text) ?? "", done: true }];
    case "reasoning": {
      const body = joined(item.summary) || joined(item.content);
      return body === "" ? [] : [{ kind: "thinking", id, text: body, done: true }];
    }
    case "commandExecution":
      return [tool(id, "Bash", { command: text(item.command) ?? "", cwd: text(item.cwd) ?? "" }, failed || (typeof item.exitCode === "number" && item.exitCode !== 0), text(item.aggregatedOutput), running)];
    case "fileChange":
      return (fileChanges(item.changes) ?? []).map((c, n) => {
        const raw = (item.changes as unknown[])[n];
        return tool(n === 0 ? id : `${id}:${n}`, changeTool(c), { file_path: changePath(c) }, failed, running || !isObject(raw) ? null : text(raw.diff), running);
      });
    case "mcpToolCall":
      return [tool(id, `mcp__${text(item.server) ?? ""}__${text(item.tool) ?? ""}`, isObject(item.arguments) ? item.arguments : {}, failed, isObject(item.error) ? text(item.error.message) : item.result ? JSON.stringify(item.result) : null, running)];
    case "dynamicToolCall":
      return [tool(id, text(item.tool) ?? "tool", isObject(item.arguments) ? item.arguments : {}, failed || item.success === false, null, running)];
    case "webSearch": return [tool(id, "WebSearch", { query: text(item.query) ?? "" }, false, null, false)];
    case "contextCompaction": return [{ kind: "notice", id, text: "Conversation compacted", level: "info" }];
    default: return [];
  }
}
