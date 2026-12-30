/*
 * ChatQuestionCard — a pending question with its options (FR-01.86, AC-4): single choice,
 * multiple choice, several questions in one card, and a free-text field. On single choice a typed
 * text REPLACES a picked option; on multiple choice both are sent (joined). The card only sends
 * once every question has an answer.
 */
import { useId, useRef, useState } from "react";
import { Check } from "lucide-react";

import type { ChatItem } from "../../types/chatWire";
import { ChatRemoteLabel } from "./ChatRemoteLabel";

type Question = Extract<ChatItem, { kind: "question" }>;

interface Props {
  item: Question;
  ready: boolean;
  onAnswer: (id: string, answers: Record<string, string>) => void;
  /** Who asks, when it is not the chat's own Claude. */
  eyebrow?: string;
}

interface Pick { chosen: string[]; other: string }

/** The answer text of one question, or null when nothing is chosen or typed. */
export function answerOf(multi: boolean, pick: Pick): string | null {
  const typed = pick.other.trim();
  if (!multi) return typed !== "" ? typed : pick.chosen[0] ?? null; // typed text replaces the picked option
  const all = [...pick.chosen, ...(typed !== "" ? [typed] : [])];
  return all.length > 0 ? all.join(", ") : null;
}

export function ChatQuestionCard({ item, ready, onAnswer, eyebrow = "Claude asks" }: Props) {
  // State by POSITION: two questions may carry the same text; only the wire answers are keyed by the text.
  const uid = useId();
  const groups = useRef<Record<number, HTMLDivElement | null>>({});
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const get = (i: number): Pick => picks[i] ?? { chosen: [], other: "" };
  const set = (i: number, next: Pick): void => setPicks((p) => ({ ...p, [i]: next }));
  const answers: Record<string, string> = {};
  let complete = item.questions.length > 0;
  for (const [i, q] of item.questions.entries()) {
    const a = answerOf(q.multiSelect === true, get(i));
    if (a === null) complete = false;
    else answers[q.question] = a;
  }
  return (
    <div className="chat-card chat-question" role="group" aria-label={eyebrow} data-testid="chat-question-card">
      <div className="chat-eyebrow">{eyebrow}</div>
      {item.remote && <ChatRemoteLabel />}
      {item.questions.map((q, qi) => {
        const multi = q.multiSelect === true;
        const pick = get(qi);
        return (
          <fieldset key={qi} className="chat-q">
            <legend className="chat-q-text" id={`${uid}-q${qi}`}>{q.question}</legend>
            {q.header && <div className="chat-eyebrow">{q.header}</div>}
            <div
              className="chat-opts"
              role={multi ? "group" : "radiogroup"}
              aria-labelledby={`${uid}-q${qi}`}
              ref={(el) => { groups.current[qi] = el; }}
              onKeyDown={multi ? undefined : (e) => {
                const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
                if (step === 0 || q.options.length === 0) return;
                e.preventDefault();
                const at = Math.max(0, q.options.findIndex((o) => pick.chosen.includes(o.label)));
                const next = (at + step + q.options.length) % q.options.length;
                set(qi, { ...pick, chosen: [q.options[next]!.label] });
                requestAnimationFrame(() => groups.current[qi]?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus());
              }}
            >
              {q.options.map((o, oi) => {
                const on = pick.chosen.includes(o.label);
                const tab = multi || on || (pick.chosen.length === 0 && oi === 0) ? 0 : -1; // one tab stop per radio group
                return (
                  <button
                    key={o.label}
                    type="button"
                    role={multi ? "checkbox" : "radio"}
                    aria-checked={on}
                    tabIndex={tab}
                    className="chat-opt"
                    data-chosen={on ? "" : undefined}
                    data-testid="chat-question-option"
                    onClick={() => set(qi, { ...pick, chosen: multi ? (on ? pick.chosen.filter((l) => l !== o.label) : [...pick.chosen, o.label]) : [o.label] })}
                  >
                    <span className="chat-opt-mark" data-multi={multi ? "" : undefined} aria-hidden="true">{on && <Check size={12} />}</span>
                    <span><span className="chat-opt-label">{o.label}</span>{o.description && <span className="chat-opt-desc">{o.description}</span>}</span>
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              className="chat-other"
              placeholder="Other..."
              aria-label={`Other answer for: ${q.question}`}
              value={pick.other}
              onChange={(e) => set(qi, { ...pick, other: e.target.value })}
              data-testid="chat-question-other"
            />
          </fieldset>
        );
      })}
      <div className="chat-actions">
        <button type="button" className="chat-btn chat-btn-primary" disabled={!ready || !complete} onClick={() => onAnswer(item.id, answers)} data-testid="chat-question-send">Send answer</button>
      </div>
    </div>
  );
}
