/*
 * ChatStep - one line of an opened activity group (FR-01.86). A tool line selects its step: the detail shows in
 * the info panel beside the chat where there is one, else in place under the line. Thinking opens in place.
 */
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, Check, X } from "lucide-react";

import { useChatAppearanceValue } from "../../hooks/useChatAppearance";
import type { ChatItem, DecisionState } from "../../types/chatWire";
import { useActiveChatPlace } from "../external/chatSlot";
import { useStepStore, useStepValue } from "../external/stepDetailSlot";
import { decisionLine, toolLine } from "./chatToolSummary";
import { StepDetail } from "./StepDetail";
import { isAgentStep, stepState, type ToolItem } from "./stepKind";

/** The feed's way to stop following the end, for a step that is brought into view. */
export const FeedDetachContext = createContext<() => void>(() => undefined);

/** "Read, 3 steps" for a running agent: its last tool and how many it used so far. */
function progressText(task: NonNullable<ToolItem["task"]>): string {
  const parts = [task.lastTool, task.toolUses ? `${task.toolUses} ${task.toolUses === 1 ? "step" : "steps"}` : undefined].filter((p): p is string => p !== undefined && p !== "");
  return parts.join(", ");
}

function ToolStep({ item }: { item: ToolItem }) {
  const store = useStepStore();
  const place = useActiveChatPlace();
  const appearance = useChatAppearanceValue();
  const selected = useStepValue(store, (s) => s.selected === item.id);
  const beside = useStepValue(store, (s) => s.available[place] === true);
  const host = useStepValue(store, (s) => s.host[place] ?? null);
  const reveal = useStepValue(store, (s) => (s.reveal?.id === item.id ? s.reveal.nonce : 0));
  const line = useRef<HTMLLIElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const detach = useContext(FeedDetachContext);
  const detachRef = useRef(detach);
  detachRef.current = detach;
  // Asked into view (the running strip): after the commit that renders it, once, where the detail opens in place. The reader stays on it.
  useLayoutEffect(() => {
    if (!selected || reveal === 0) return;
    store.consumeReveal();
    if (beside) return; // shown in the panel: the conversation stays where it is
    detachRef.current();
    line.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected, reveal, beside, store]);

  const state = stepState(item);
  const agent = isAgentStep(item);
  const progress = agent && state === "running" && item.task ? progressText(item.task) : "";
  const close = (): void => {
    const opener = store.takeOpener(); // selected from the running strip: back to that entry
    store.clear();
    // The entry may have ended meanwhile and this line may be unseen (its group closed): then the conversation itself.
    const own = button.current?.closest("[hidden]") ? null : button.current;
    const feed = line.current?.closest<HTMLElement>("[data-testid=chat-feed]") ?? null;
    (opener ?? own ?? feed)?.focus({ preventScroll: true });
    // Ending the selection can take this line's group out of the conversation (the running group): then the conversation keeps the focus.
    requestAnimationFrame(() => { if ((document.activeElement === null || document.activeElement === document.body) && feed?.isConnected) feed.focus({ preventScroll: true }); });
  };
  const detail = <StepDetail item={item} taskId={store.scope} onClose={close} />;
  return (
    <li ref={line} className="chat-step" data-status={state === "failed" ? "error" : state} data-testid="chat-step" data-task={agent ? "" : undefined}>
      <button ref={button} type="button" className="chat-step-btn" aria-expanded={selected} aria-current={selected ? "true" : undefined} onClick={() => (selected ? store.clear() : store.select(item.id))}>
        <span className="chat-step-mark" aria-hidden="true">{agent && state === "running" ? <Bot size={12} data-testid="chat-task-agent" /> : state === "failed" ? <X size={12} /> : state === "done" ? <Check size={12} /> : null}</span>
        <span className="chat-step-text">{toolLine(item)}{progress !== "" && <span className="chat-task-progress" data-testid="chat-task-progress"> ({progress})</span>}</span>
        {state === "failed" && <span className="chat-act-fail">failed</span>}
        {state === "stopped" && <span className="chat-act-stopped" data-testid="chat-task-stopped">stopped</span>}
      </button>
      {/* Beside the chat: into the panel's host (never in place while it is on its way there). */}
      {selected && (beside ? host && createPortal(<div data-chat-appearance={appearance}>{detail}</div>, host) : detail)}
    </li>
  );
}

/** A withdrawn request and a state this build does not know are decided, muted: no check mark, no error colour (W-c). */
function decisionTone(state: DecisionState): "done" | "error" | "withdrawn" | "closed" {
  if (state === "allowed" || state === "answered" || state === "approved") return "done";
  if (state === "denied" || state === "rejected" || state === "expired") return "error";
  return state === "withdrawn" ? "withdrawn" : "closed";
}

export function ChatStep({ item }: { item: ChatItem }) {
  const [open, setOpen] = useState(false);
  if (item.kind === "tool") return <ToolStep item={item} />;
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
    const tone = decisionTone(item.state);
    return (
      <li className="chat-step" data-status={tone} data-testid="chat-decision">
        <span className="chat-step-static"><span className="chat-step-mark" aria-hidden="true">{tone === "done" || tone === "error" ? <Check size={12} /> : null}</span><span className="chat-step-text">{decisionLine(item)}</span></span>
      </li>
    );
  }
  return null;
}
