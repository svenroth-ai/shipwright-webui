/*
 * SwChatPane — the chat frame of a Shipwright 2.0 change: one line per step, what
 * the author said and ran in its last turns (the chat's own reply and step rows),
 * then the open question, confirmation and stop as the chat's own cards. Once the
 * change names its author session (`live`), the chat of that session is shown with
 * its message field, and those cards sit in it. Answering goes the Inbox's way
 * (`useSwDecision`); "Stop run" and "Resume" stay in the header.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, type ReactNode } from "react";

import { useExternalTask } from "../../hooks/useExternalTasks";
import { followSwChange, SW_FOLLOW_POLL_MS, swFollowing } from "../../hooks/useSwFollow";
import { fetchSwChatFrame, swChatKey, type SwChatItem } from "../../lib/swChatApi";
import { SW_EARLIER_MESSAGES, SwMessagesContext, SwWaitingContext } from "./swChat";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import type { SwInboxAction } from "../../lib/swInboxApi";
import { SwActionPanel, useSwappedProposal } from "../../pages/inbox/SwActionPanel";
import { swRevision, useSwDecision } from "../../pages/inbox/useSwDecision";
import { CenteredChatLoading } from "../common/ChatLoading";
import { ConversationSurface } from "../common/ConversationSurface";
import { DecisionNotes } from "../common/DecisionNotes";
import type { ChatItem } from "../../types/chatWire";
import { inputField } from "./chatToolSummary";
import { ChatNoDiagramsContext } from "../external/chatMarkdown";
import { ChatFeed } from "./ChatFeed";
import { ChatPlanCard } from "./ChatPlanCard";
import { useImagePreviews } from "./chatImages";

const POLL_MS = 3_000;

interface Props {
  taskId: string;
  active: boolean;
  appearance: string;
  /** The chat of the change's session, with these below its transcript. */
  live?: (work: ReactNode) => ReactNode;
}

export function SwChatPane({ taskId, active, appearance, live }: Props) {
  const client = useExternalTask(taskId).data?.runtime === "codex" ? "Codex" : "Claude";
  const qc = useQueryClient();
  const frame = useQuery({ queryKey: swChatKey(taskId), queryFn: () => fetchSwChatFrame(taskId), refetchInterval: active ? (query) => (query.state.data?.pending || swFollowing(qc, taskId) ? SW_FOLLOW_POLL_MS : POLL_MS) : false });
  const previews = useImagePreviews(taskId);
  // "Not read yet" answers with nothing while a change is re-read: the cards, and what is typed in them, stay.
  const last = useRef(frame.data);
  if (frame.data?.items.length || frame.data?.live) last.current = frame.data;
  const data = last.current;
  const items = useMemo(() => data?.items.map(withTarget) ?? [], [data]);
  // The kept window can move on with as many rows as before: the newest one's id says that something came.
  const newest = [...items].reverse().find((item) => item.kind !== "notice")?.id;
  const cards = data?.entries.map((entry) => (
    // A new question or proposal is a new card: nothing typed for the old one survives.
    <SwEntry key={`${entry.taskId}:${entry.action?.type === "confirm" ? `confirm:${entry.action.stopId ?? ""}` : swRevision(entry.action)}`} entry={entry} client={client} taskId={taskId} />
  ));
  if (data?.live && live) {
    const waiting = { list: data.waiting, at: data.waitingAt, stopped: data.stopped, idle: data.idle };
    // The transcript holds what the author said and did. The step lines, reviews and checks among them, are not in it.
    const lines = data.items.filter((item) => item.kind === "notice" && !item.id.startsWith("sw-turn-") && item.id !== "sw-no-steps");
    // The turn output keeps a window: what fell out of it takes the operator's messages with it.
    const trimmed = data.items.some((item) => item.id === "sw-turn-earlier");
    return (
      <>
        <SwMessagesContext.Provider value={data.messages}>
        <SwWaitingContext.Provider value={waiting}>
        {live(
          <ChatNoDiagramsContext.Provider value={true}>
            {trimmed && <div className="chat-notice-line" data-level="info">{SW_EARLIER_MESSAGES}</div>}
            {lines.map((item) => item.kind === "notice" && <div key={item.id} className="chat-notice-line" data-level={item.level} title={(item as { title?: string }).title}>{item.text}</div>)}
            {data.working && <div className="chat-notice-line" data-level="info" data-testid="sw-chat-working">{data.working}</div>}
            {cards}
          </ChatNoDiagramsContext.Provider>,
        )}
        </SwWaitingContext.Provider>
        </SwMessagesContext.Provider>
      </>
    );
  }

  return (
    <ConversationSurface testId="chat-pane" appearance={appearance}>
      {!data ? (
        frame.isError ? <p className="chat-empty" role="alert">{frame.error.message}</p> : <CenteredChatLoading text="Loading chat…" />
      ) : (
        <ChatNoDiagramsContext.Provider value={true}>
          <ChatFeed
            items={items}
            revision={newest}
            running={Boolean(data.working)}
            activity={data.working}
            ready
            active={active}
            previews={previews}
            conversationWork={cards}
            onAnswer={() => undefined}
            onPlan={() => undefined}
          />
        </ChatNoDiagramsContext.Provider>
      )}
    </ConversationSurface>
  );
}

/** A tool's target goes where this chat reads the file or command of that tool. */
function withTarget(item: SwChatItem): ChatItem {
  if (item.kind !== "tool" || !item.target) return item;
  return { ...item, input: { [inputField(item.name) || "target"]: item.target } };
}

const plain = (markdown: string): string => markdown.replace(/\*\*/g, "");

function SwEntry({ entry, client, taskId }: { entry: SwQuestionInboxItem; client: string; taskId: string }) {
  const qc = useQueryClient();
  const action = entry.action;
  const reread = () => followSwChange(qc, taskId);
  // A stop that only needs resuming is the header's "Resume"; an entry without an action cannot be answered.
  if (!action || action.type === "resume") {
    // The reason alone: "Resume" is in the header of this page.
    const text = action ? `Stopped: ${action.question}` : plain(entry.text);
    return <div className="chat-notice-line" data-level="warn" data-testid="sw-chat-stop">{text}</div>;
  }
  if (action.type === "confirm") return <SwConfirm entry={entry} action={action} onSent={reread} />;
  // The Inbox's own answer field (length limit, kept draft) in the chat's question card.
  const affected = entry.text.split("\n").find((part) => part.startsWith("Affected: "));
  return (
    <div className="chat-row flex-col" data-testid="sw-chat-entry">
      <div className="chat-card chat-question" role="group" aria-label={`${client} asks`} data-testid="chat-question-card">
        <div className="chat-eyebrow">{`${client} asks`}</div>
        <p className="chat-q-text chat-q-sw m-0">{action.question}</p>
        {affected && <p className="chat-card-desc">{affected}</p>}
        <SwActionPanel item={entry} itemKey={entry.taskId} look="chat" onSent={reread} />
      </div>
    </div>
  );
}

function SwConfirm({ entry, action, onSent }: { entry: SwQuestionInboxItem; action: Extract<SwInboxAction, { type: "confirm" }>; onSent: () => void }) {
  const decision = useSwDecision(entry, onSent);
  const proposal = useSwappedProposal(`${swRevision(action)} ${action.shown}`);
  return (
    <div className="chat-row flex-col" data-testid="sw-chat-entry">
      <ChatPlanCard
        item={{ kind: "plan", id: entry.taskId, state: "pending", plan: entry.text, input: {} }}
        ready={!decision.blocked && !proposal.fresh && !decision.recorded}
        eyebrow="To confirm"
        approveOnly
        onDecide={() => decision.send(action)}
      />
      <DecisionNotes
        note={proposal.changed ? "The proposal has changed." : null}
        error={decision.errorText}
        held={decision.held}
        onRecheck={decision.recheck}
        tone="chat"
        testIdBase="sw-chat-decision"
      />
    </div>
  );
}
