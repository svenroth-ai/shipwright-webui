/*
 * ChatActivity — everything Claude did between two replies as ONE muted line (FR-01.86, AC-2, AC-3).
 * The line names the current step while it runs and summarises when done; activating it opens the
 * steps. A failed step is marked in the error colour. Decided requests are steps too: the outcome
 * of a permission is a muted line, not a card. No dot leads a line: a running group names itself in ink
 * (pulsing where motion is allowed), a failed one in the error colour.
 */
import { useState } from "react";
import { Bot, Check, ChevronRight, X } from "lucide-react";

import type { ChatItem } from "../../types/chatWire";
import { ChatText } from "./ChatText";
import { decisionLine, groupInfo, toolLine } from "./chatToolSummary";

export { decisionLine };

/** "Read, 3 steps" for a running agent: its last tool and how many it used so far. */
function progressText(task: NonNullable<Extract<ChatItem, { kind: "tool" }>["task"]>): string {
  const parts = [task.lastTool, task.toolUses ? `${task.toolUses} ${task.toolUses === 1 ? "step" : "steps"}` : undefined].filter((p): p is string => p !== undefined && p !== "");
  return parts.join(", ");
}

/** A step an agent made: the agent symbol and progress while it runs, what it returned (as formatted text) when opened. */
function TaskStep({ item }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const task = item.task!;
  // The agent's own status decides, not the tool item's: a turn's end can leave the item `error` while the agent later completes (X-3).
  const failed = task.status === "failed";
  const running = task.status === "running";
  const stopped = task.status === "stopped";
  const summary = task.summary !== undefined && task.summary !== "" && task.summary !== item.result ? task.summary : undefined;
  const openable = item.result !== undefined || summary !== undefined;
  const progress = running ? progressText(task) : "";
  return (
    <li className="chat-step" data-status={failed ? "error" : running ? "running" : stopped ? "stopped" : "done"} data-testid="chat-step" data-task="">
      <button type="button" className="chat-step-btn" aria-expanded={openable ? open : undefined} disabled={!openable} onClick={() => setOpen((v) => !v)}>
        <span className="chat-step-mark" aria-hidden="true">{running ? <Bot size={12} data-testid="chat-task-agent" /> : failed ? <X size={12} /> : stopped ? null : <Check size={12} />}</span>
        <span className="chat-step-text">{toolLine(item)}{progress !== "" && <span className="chat-task-progress" data-testid="chat-task-progress"> ({progress})</span>}</span>
        {failed && <span className="chat-act-fail">failed</span>}
        {stopped && <span className="chat-act-stopped" data-testid="chat-task-stopped">stopped</span>}
      </button>
      {open && (
        <div className="chat-step-result chat-task-result" data-testid="chat-task-result" data-error={failed ? "" : undefined}>
          {item.result !== undefined && <ChatText text={item.result} done />}
          {summary !== undefined && <ChatText text={summary} done />}
        </div>
      )}
    </li>
  );
}

function Step({ item }: { item: ChatItem }) {
  const [open, setOpen] = useState(false);
  if (item.kind === "tool" && item.task?.type === "agent") return <TaskStep item={item} />;
  if (item.kind === "tool") {
    const body = item.result;
    return (
      <li className="chat-step" data-status={item.status} data-testid="chat-step">
        <button type="button" className="chat-step-btn" aria-expanded={body !== undefined ? open : undefined} disabled={body === undefined} onClick={() => setOpen((v) => !v)}>
          <span className="chat-step-mark" aria-hidden="true">{item.status === "error" ? <X size={12} /> : item.status === "done" ? <Check size={12} /> : null}</span>
          <span className="chat-step-text">{toolLine(item)}</span>
          {item.status === "error" && <span className="chat-act-fail">failed</span>}
        </button>
        {open && body !== undefined && <pre className="chat-step-result" data-error={item.status === "error" ? "" : undefined}>{body}</pre>}
      </li>
    );
  }
  if (item.kind === "thinking") {
    return (
      <li className="chat-step" data-testid="chat-step">
        <button type="button" className="chat-step-btn" aria-expanded={open} disabled={item.text === ""} onClick={() => setOpen((v) => !v)}>
          <span className="chat-step-mark" aria-hidden="true" />
          <span className="chat-step-text">Thinking</span>
        </button>
        {open && <p className="chat-step-result chat-think">{item.text}</p>}
      </li>
    );
  }
  if (item.kind === "permission" || item.kind === "question" || item.kind === "plan") {
    return (
      <li className="chat-step" data-status={item.state === "denied" || item.state === "rejected" || item.state === "expired" ? "error" : "done"} data-testid="chat-decision">
        <span className="chat-step-static"><span className="chat-step-mark" aria-hidden="true"><Check size={12} /></span><span className="chat-step-text">{decisionLine(item)}</span></span>
      </li>
    );
  }
  return null;
}

interface Props {
  items: ChatItem[];
  /** The turn is running and this is the last group: a running step may name itself. */
  live: boolean;
}

export function ChatActivity({ items, live }: Props) {
  const [open, setOpen] = useState(false);
  const info = groupInfo(items, live);
  return (
    <div className="chat-group" data-testid="chat-activity" data-live={info.running ? "" : undefined} data-failed={info.failed ? "" : undefined}>
      <button type="button" className="chat-act-line" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="chat-act-text" title={info.headline}>{info.headline}</span>
        <ChevronRight size={12} className="chat-chev" aria-hidden="true" />
      </button>
      {open && <ul className="chat-steps">{items.map((i) => <Step key={i.id} item={i} />)}</ul>}
    </div>
  );
}
