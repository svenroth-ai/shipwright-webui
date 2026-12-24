/*
 * ChatRunning — what still runs while Claude works or after it has finished (FR-01.86, AC-8, AC-10, E-9, R-11).
 *
 * A strip between the feed and the message field. Agents come from the tool items whose task is a running agent;
 * shells (and anything else) come from the meta's background list, agent entries left out, unique by task id. It is
 * in the DOM only while something runs, carries no timer and no motion of its own: under reduced motion it is static and complete.
 * An entry whose step the chat knows is a control. An agent's opens the Agents window on that agent, and selects
 * the step only when a fresh scan of the session does not know it either; a shell's selects the step. A click the
 * user has moved on from (another entry, a step picked in the conversation) does neither. The controls
 * stay outside the live region, which announces the names only.
 */
import { Bot, SquareTerminal } from "lucide-react";
import { useRef, useState } from "react";

import type { ChatBackgroundTask, ChatItem } from "../../types/chatWire";
import { useAgentsOpener } from "../external/agentsWindowSlot";
import { useStepStore } from "../external/stepDetailSlot";
import { isAgentStep } from "./stepKind";

interface Entry { key: string; kind: "agent" | "shell"; text: string; progress?: string; itemId?: string; agentIds?: string[] }

/** The entries to show, in order: agents first, then background tasks. Pure. */
export function runningEntries(items: ChatItem[], background: ChatBackgroundTask[] | undefined): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const i of items) {
    if (i.kind !== "tool" || !isAgentStep(i) || i.task?.status !== "running" || seen.has(i.task.taskId)) continue;
    seen.add(i.task.taskId);
    const t = i.task;
    const doing = [t.lastTool, t.toolUses ? `${t.toolUses} ${t.toolUses === 1 ? "step" : "steps"}` : undefined].filter((p): p is string => p !== undefined && p !== "").join(", ");
    out.push({ key: t.taskId, itemId: i.id, agentIds: [t.taskId, i.id], kind: "agent", text: t.description || "Agent", ...(doing !== "" ? { progress: doing } : {}) });
  }
  for (const b of background ?? []) {
    if (b.type === "agent" || seen.has(b.taskId)) continue;
    seen.add(b.taskId);
    const started = items.find((i) => i.kind === "tool" && i.task?.taskId === b.taskId);
    out.push({ key: b.taskId, ...(started ? { itemId: started.id } : {}), kind: "shell", text: b.description || (b.type === "shell" ? "Shell" : "Background task") });
  }
  return out;
}

function EntryBody({ e }: { e: Entry }) {
  return (
    <>
      {e.kind === "agent" ? <Bot size={12} aria-hidden="true" /> : <SquareTerminal size={12} aria-hidden="true" />}
      <span className="chat-running-text" title={e.text}>{e.text}</span>
      {e.progress !== undefined && <span className="chat-running-progress" aria-hidden="true" data-testid="chat-running-progress">({e.progress})</span>}
    </>
  );
}

export function ChatRunning({ items, background }: { items: ChatItem[]; background: ChatBackgroundTask[] | undefined }) {
  const store = useStepStore();
  const openAgent = useAgentsOpener();
  const pending = useRef<{ key: string } | null>(null); // the agent attempt under way; a later click replaces it
  const [busy, setBusy] = useState<string | null>(null);
  const entries = runningEntries(items, background);
  if (entries.length === 0) return null;
  const select = async (e: Entry, button: HTMLElement) => {
    if (pending.current?.key === e.key) return;
    const attempt = { key: e.key };
    pending.current = attempt;
    const picked = store.get().selected;
    // Not replaced, no other step picked meanwhile, and the entry is still there.
    const wanted = () => pending.current === attempt && store.get().selected === picked && button.isConnected;
    const opening = e.agentIds ? openAgent(e.agentIds, button, wanted) : null;
    setBusy(opening ? e.key : null);
    if (opening) {
      const outcome = await opening;
      if (pending.current === attempt) {
        pending.current = null;
        setBusy(null);
      }
      if (outcome !== "unknown") return;
    } else pending.current = null;
    store.select(e.itemId!, true, button);
  };
  // The region announces which entries exist (name and description); the changing progress text stays out of it.
  return (
    <div className="chat-running" data-testid="chat-running">
      <span className="sr-only" role="status" aria-label="Running now">{entries.map((e) => e.text).join(", ")}</span>
      <ul className="chat-running-list">
        {entries.map((e) => (
          <li key={e.key} className="chat-running-item" data-kind={e.kind} data-testid={`chat-running-${e.kind}`}>
            {e.itemId === undefined ? <EntryBody e={e} /> : (
              <button type="button" className="chat-running-btn" data-testid="chat-running-open" aria-busy={busy === e.key || undefined} onClick={(ev) => void select(e, ev.currentTarget)}><EntryBody e={e} /></button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
