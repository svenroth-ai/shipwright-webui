/*
 * SwChatPane — the chat frame of a Shipwright 2.0 change: one line per step, then
 * its open question, confirmation and stop as the chat's own cards. No session
 * stands behind it, so it has no message field. Answering goes the Inbox's way
 * (`useSwDecision`); "Stop run" and "Resume" stay in the header.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { useExternalTask } from "../../hooks/useExternalTasks";
import { fetchSwChatFrame, swChatKey } from "../../lib/swChatApi";
import type { SwQuestionInboxItem } from "../../lib/inboxItemTypes";
import { useSwappedProposal } from "../../pages/inbox/SwActionPanel";
import { swRevision, useSwDecision } from "../../pages/inbox/useSwDecision";
import { CenteredChatLoading } from "../common/ChatLoading";
import { ConversationSurface } from "../common/ConversationSurface";
import { DecisionNotes } from "../common/DecisionNotes";
import { ChatFeed } from "./ChatFeed";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import { useImagePreviews } from "./chatImages";

const POLL_MS = 3_000;

interface Props {
  taskId: string;
  active: boolean;
  appearance: string;
}

export function SwChatPane({ taskId, active, appearance }: Props) {
  const client = useExternalTask(taskId).data?.runtime === "codex" ? "Codex" : "Claude";
  const frame = useQuery({ queryKey: swChatKey(taskId), queryFn: () => fetchSwChatFrame(taskId), refetchInterval: active ? POLL_MS : false });
  const previews = useImagePreviews(taskId);
  // "Not read yet" answers with nothing while a change is re-read: the cards, and what is typed in them, stay.
  const last = useRef(frame.data);
  if (frame.data?.items.length) last.current = frame.data;
  const data = last.current;
  return (
    <ConversationSurface testId="chat-pane" appearance={appearance}>
      {!data ? (
        frame.isError ? <p className="chat-empty" role="alert">{frame.error.message}</p> : <CenteredChatLoading text="Loading chat…" />
      ) : (
        <ChatFeed
          items={data.items}
          running={false}
          ready
          active={active}
          previews={previews}
          conversationWork={data.entries.map((entry) => (
            // A new question or proposal is a new card: nothing typed for the old one survives.
            <SwEntry key={`${entry.taskId}:${entry.action?.type === "confirm" ? "confirm" : swRevision(entry.action)}`} entry={entry} client={client} taskId={taskId} />
          ))}
          onAnswer={() => undefined}
          onPlan={() => undefined}
        />
      )}
    </ConversationSurface>
  );
}

const plain = (markdown: string): string => markdown.replace(/\*\*/g, "");

function SwEntry({ entry, client, taskId }: { entry: SwQuestionInboxItem; client: string; taskId: string }) {
  const qc = useQueryClient();
  const action = entry.action;
  const reread = () => void qc.invalidateQueries({ queryKey: swChatKey(taskId) });
  const decision = useSwDecision(entry, reread);
  const proposal = useSwappedProposal(action?.type === "confirm" ? `${swRevision(action)} ${action.shown}` : "");

  // A stop that only needs resuming is the header's "Resume"; an entry without an action cannot be answered.
  if (!action || action.type === "resume") {
    // Not the Inbox's sentence about resuming: the header's "Resume" here also starts the run.
    const text = action ? `Stopped: ${action.question}` : plain(entry.text);
    return <div className="chat-notice-line" data-level="warn" data-testid="sw-chat-stop">{text}</div>;
  }
  const ready = !decision.blocked && !proposal.fresh && !decision.recorded;
  return (
    <div className="chat-row flex-col" data-testid="sw-chat-entry">
      {action.type === "answer" ? (
        <ChatQuestionCard
          item={{ kind: "question", id: entry.taskId, state: "pending", questions: [{ question: action.question, options: [] }] }}
          ready={ready}
          eyebrow={`${client} asks`}
          onAnswer={(_id, answers) => decision.send({ ...action, answer: answers[action.question] ?? "" })}
        />
      ) : (
        <ChatPlanCard
          item={{ kind: "plan", id: entry.taskId, state: "pending", plan: entry.text, input: {} }}
          ready={ready}
          eyebrow="To confirm"
          approveOnly
          onDecide={() => decision.send(action)}
        />
      )}
      <DecisionNotes
        note={proposal.changed ? "The proposal has changed." : null}
        error={decision.errorText}
        held={decision.held}
        onRecheck={decision.recheck}
        tone="light"
        testIdBase="sw-chat-decision"
      />
    </div>
  );
}
