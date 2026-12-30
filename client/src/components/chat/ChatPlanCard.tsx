/*
 * ChatPlanCard — a pending plan: Approve and Keep planning (FR-01.86, AC-4). The plan text is
 * rendered as Markdown and scrolls inside the card.
 */
import type { ChatItem } from "../../types/chatWire";
import { MarkdownText } from "../external/MarkdownText";
import { ChatRemoteLabel } from "./ChatRemoteLabel";

type Plan = Extract<ChatItem, { kind: "plan" }>;

interface Props {
  item: Plan;
  ready: boolean;
  onDecide: (id: string, decision: "approve" | "keep_planning") => void;
  eyebrow?: string;
  /** There is nothing but to approve (a Shipwright 2.0 confirmation). */
  approveOnly?: boolean;
}

export function ChatPlanCard({ item, ready, onDecide, eyebrow = "Claude has a plan", approveOnly = false }: Props) {
  return (
    <div className="chat-card chat-plan" role="group" aria-label="Plan" data-testid="chat-plan-card">
      <div className="chat-eyebrow">{eyebrow}</div>
      {item.remote && <ChatRemoteLabel />}
      <div className="chat-plan-body"><MarkdownText text={item.plan} /></div>
      <div className="chat-actions">
        {!approveOnly && <button type="button" className="chat-btn chat-btn-quiet2" disabled={!ready} onClick={() => onDecide(item.id, "keep_planning")} data-testid="chat-plan-keep">Keep planning</button>}
        <button type="button" className="chat-btn chat-btn-primary" disabled={!ready} onClick={() => onDecide(item.id, "approve")} data-testid="chat-plan-approve">Approve</button>
      </div>
    </div>
  );
}
