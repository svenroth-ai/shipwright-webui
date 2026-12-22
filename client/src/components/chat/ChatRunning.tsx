/*
 * ChatRunning — what still runs while Claude works or after it has finished (FR-01.86, AC-8, AC-10, E-9, R-11).
 *
 * A strip between the feed and the message field. Agents come from the tool items whose task is a running agent;
 * shells (and anything else) come from the meta's background list, agent entries left out, unique by task id. It is
 * in the DOM only while something runs, carries no timer and no motion of its own: under reduced motion it is static and complete.
 */
import { Bot, SquareTerminal } from "lucide-react";

import type { ChatBackgroundTask, ChatItem } from "../../types/chatWire";

interface Entry { key: string; kind: "agent" | "shell"; text: string; progress?: string }

/** The entries to show, in order: agents first, then background tasks. Pure. */
export function runningEntries(items: ChatItem[], background: ChatBackgroundTask[] | undefined): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const i of items) {
    if (i.kind !== "tool" || i.task?.type !== "agent" || i.task.status !== "running" || seen.has(i.task.taskId)) continue;
    seen.add(i.task.taskId);
    const t = i.task;
    const doing = [t.lastTool, t.toolUses ? `${t.toolUses} ${t.toolUses === 1 ? "step" : "steps"}` : undefined].filter((p): p is string => p !== undefined && p !== "").join(", ");
    out.push({ key: t.taskId, kind: "agent", text: t.description || "Agent", ...(doing !== "" ? { progress: doing } : {}) });
  }
  for (const b of background ?? []) {
    if (b.type === "agent" || seen.has(b.taskId)) continue;
    seen.add(b.taskId);
    out.push({ key: b.taskId, kind: "shell", text: b.description || (b.type === "shell" ? "Shell" : "Background task") });
  }
  return out;
}

export function ChatRunning({ items, background }: { items: ChatItem[]; background: ChatBackgroundTask[] | undefined }) {
  const entries = runningEntries(items, background);
  if (entries.length === 0) return null;
  // The region announces which entries exist (name and description); the changing progress text stays out of it (aria-hidden).
  return (
    <div className="chat-running" data-testid="chat-running" role="status" aria-label="Running now">
      <ul className="chat-running-list">
        {entries.map((e) => (
          <li key={e.key} className="chat-running-item" data-kind={e.kind} data-testid={`chat-running-${e.kind}`}>
            {e.kind === "agent" ? <Bot size={12} aria-hidden="true" /> : <SquareTerminal size={12} aria-hidden="true" />}
            <span className="chat-running-text" title={e.text}>{e.text}</span>
            {e.progress !== undefined && <span className="chat-running-progress" aria-hidden="true" data-testid="chat-running-progress">({e.progress})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
