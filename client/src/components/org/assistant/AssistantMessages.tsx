/*
 * AssistantMessages — the messages between assistants on an assistant's page,
 * under "Doing now" (assistant-sessions WU 7, AS-17, mockup 07): the newest
 * ones this assistant sent or received, from `leadwright message list
 * --assistant <id>` through `GET /api/org/leads/:id/messages`.
 *
 * Read only. A message is stored and its recipient woken by Leadwright; the
 * WebUI never sends one and never types anything into a session. A message
 * held for the operator (a sender in "proposes", or past the round brake) is
 * also an item in the Inbox and in "Waiting for you", where it is approved.
 * Nothing shows while there are none; a failed read says so in one line.
 */

import { useQuery } from "@tanstack/react-query";

import { fetchAssistantMessages, itemKeys, type AssistantMessageView } from "../../../lib/itemsApi";
import { formatRelativeTime } from "../../../lib/formatTime";

const STATE_WORDS: Record<AssistantMessageView["state"], string> = {
  proposed: "waits for your OK",
  sent: "delivered",
  read: "read",
  answered: "answered",
  refused: "refused",
};

/** "to <name>" for a message this assistant sent, "from <name>" for one it received. */
function directionText(message: AssistantMessageView, id: string): string {
  return message.fromId === id ? `to ${message.toName}` : `from ${message.fromName}`;
}

function MessageRow({ message, id }: { message: AssistantMessageView; id: string }) {
  return (
    <div className="logentry ax-message" data-testid={`assistant-message-${message.id}`} data-state={message.state} data-direction={message.fromId === id ? "sent" : "received"}>
      <span className="inbox-dchip is-assistant">{STATE_WORDS[message.state]}</span>
      <span className="le-title [overflow-wrap:anywhere]">
        Message {directionText(message, id)}
        {message.about !== null && <span className="font-normal text-[var(--muted)]"> about {message.about}</span>}
        <span className="block whitespace-pre-wrap text-[12.5px] font-normal text-[var(--muted)] line-clamp-3">{message.text}</span>
      </span>
      <span className="text-[12px] text-[var(--muted)]" title={message.at}>
        {formatRelativeTime(message.at)}
      </span>
    </div>
  );
}

export function AssistantMessages({ id }: { id: string }) {
  const messages = useQuery({
    queryKey: itemKeys.messages(id),
    queryFn: () => fetchAssistantMessages(id),
    retry: false,
    // A read starts a Leadwright process (~1 s): re-read once a minute while the page is open, not on window focus.
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  if (messages.isPending) return null;
  if (messages.isError) {
    return (
      <div className="px-4 pb-3 text-[12.5px] text-[var(--muted)]" role="status" data-testid="assistant-messages-error">
        The messages between assistants could not be read right now.
      </div>
    );
  }
  const { messages: list, total } = messages.data;
  if (list.length === 0) return null;
  return (
    <div data-testid="assistant-messages">
      {list.map((message) => (
        <MessageRow key={message.id} message={message} id={id} />
      ))}
      {total > list.length && (
        <div className="px-4 pb-3 text-[12px] text-[var(--muted)]" data-testid="assistant-messages-more">
          Showing the newest {list.length} of {total} messages.
        </div>
      )}
    </div>
  );
}
