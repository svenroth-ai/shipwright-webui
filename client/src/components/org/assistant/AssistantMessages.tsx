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

function MessageRow({ message, id, history }: { message: AssistantMessageView; id: string; history: boolean }) {
  return (
    <div className="org-row ax-message" data-testid={`assistant-message-${message.id}`} data-state={message.state} data-direction={message.fromId === id ? "sent" : "received"}>
      <span className="ax-state is-idle">{STATE_WORDS[message.state]}</span>
      <span className="org-row-main font-medium">
        Message {directionText(message, id)}
        {message.about !== null && <span className="org-muted font-normal"> about {message.about}</span>}
        <span className={history ? "org-meta block break-words whitespace-pre-wrap font-normal" : "org-meta block whitespace-pre-wrap font-normal line-clamp-3"}>{message.text}</span>
      </span>
      <span className="org-meta" title={message.at}>
        {formatRelativeTime(message.at)}
      </span>
    </div>
  );
}

export function AssistantMessages({ id, history = false }: { id: string; history?: boolean }) {
  const messages = useQuery({
    queryKey: itemKeys.messages(id),
    queryFn: () => fetchAssistantMessages(id),
    retry: false,
    // A read starts a Leadwright process (~1 s): re-read once a minute while the page is open, not on window focus.
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  if (messages.isPending) return history ? <p role="status" className="org-muted">Loading messages…</p> : null;
  if (messages.isError) {
    return (
      <div className="org-row org-muted" role="status" data-testid="assistant-messages-error">
        The messages between assistants could not be read right now. {history && <button type="button" className="btn-outline" onClick={() => void messages.refetch()}>Try again</button>}
      </div>
    );
  }
  const { messages: list, total } = messages.data;
  if (list.length === 0) return history ? <p className="org-muted">No assistant messages yet.</p> : null;
  return (
    <div className="org-rows" data-testid="assistant-messages">
      {list.map((message) => (
        <MessageRow key={message.id} message={message} id={id} history={history} />
      ))}
      {total > list.length && (
        <div className="org-row org-meta" data-testid="assistant-messages-more">
          Showing the newest {list.length} of {total} messages.
        </div>
      )}
    </div>
  );
}
