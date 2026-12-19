/*
 * ChatActivity — everything Claude did between two replies as ONE muted line (FR-01.86, AC-2, AC-3).
 * The line names the current step while it runs and summarises when done; activating it opens the
 * steps. A failed step is marked in the error colour. Decided requests are steps too: the outcome
 * of a permission is a muted line, not a card.
 */
import { useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";

import type { ChatItem } from "../../types/chatWire";
import { groupInfo, toolLine } from "./chatToolSummary";

type Of<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

/** The one-line outcome of a decided request. */
export function decisionLine(item: Of<"permission"> | Of<"question"> | Of<"plan">): string {
  if (item.state === "expired") return "A request expired before it was answered";
  if (item.kind === "permission") {
    const what = toolLine({ name: item.toolName, input: item.input, status: "done" });
    return item.state === "allowed" ? `Allowed: ${what}` : `Denied: ${what}`;
  }
  if (item.kind === "plan") return item.state === "approved" ? "Plan approved" : "Kept planning";
  const answers = Object.entries(item.answers ?? {}).map(([q, a]) => `${q} ${a}`);
  return answers.length > 0 ? `Answered: ${answers.join("; ")}` : "Question answered";
}

function Step({ item }: { item: ChatItem }) {
  const [open, setOpen] = useState(false);
  if (item.kind === "tool") {
    const body = item.result;
    return (
      <li className="chat-step" data-status={item.status} data-testid="chat-step">
        <button type="button" className="chat-step-btn" aria-expanded={body !== undefined ? open : undefined} disabled={body === undefined} onClick={() => setOpen((v) => !v)}>
          <span className="chat-step-mark" aria-hidden="true">{item.status === "error" ? <X size={12} /> : item.status === "done" ? <Check size={12} /> : <span className="chat-dot" />}</span>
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
          <span className="chat-step-mark" aria-hidden="true"><span className="chat-dot" /></span>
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
        <span className="chat-dot chat-act-dot" aria-hidden="true" />
        <span className="chat-act-text">{info.headline}</span>
        <ChevronRight size={14} className="chat-chev" aria-hidden="true" />
      </button>
      {open && <ul className="chat-steps">{items.map((i) => <Step key={i.id} item={i} />)}</ul>}
    </div>
  );
}
