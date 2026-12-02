/*
 * AssistantItems — what Leadwright's assistants wait for the operator on
 * (assistant-sessions WU 6; AS-15, AS-19): the open items of leadwright.json
 * (`GET /api/org/assistant-items`, no CLI call), listed above the session
 * groups like the fold reminders. `learning_fold` items are not here: the
 * fold reminder above already shows those, so nothing is listed or counted
 * twice. Legacy lead questions still come through the Inbox's own
 * `lead_question` rows.
 *
 * Read-only in this unit: each row names the assistant and what waits, with a
 * link to the assistant's page. The Approve, Decline and Discuss buttons are
 * WU 14D's (`AssistantItemActions`); the routes they call already exist.
 * The Inbox never writes into a session.
 *
 * Presence gating (WU B1): no state file (404 `leadwright_absent`) shows
 * nothing; a state file or items subtree that cannot be read is said as such
 * (broken is not absent). A request that never reached the server adds no
 * banner of its own.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, Hand } from "lucide-react";

import { ApiError } from "../../lib/externalApi";
import { fetchAssistantItems, itemKeys, type AssistantItemView } from "../../lib/itemsApi";

/** Re-read with the rest of the Inbox: an assistant can open an item at any time. */
const POLL_MS = 30_000;
/** Answers that mean "no Leadwright surface here", not "Leadwright is broken" (as for the fold reminders). */
const QUIET = new Set(["leadwright_absent", "host_not_allowed"]);

export function useAssistantItems(): { items: AssistantItemView[]; error: unknown; isPending: boolean } {
  const query = useQuery({
    queryKey: itemKeys.list,
    queryFn: fetchAssistantItems,
    retry: false,
    refetchInterval: (q) => (q.state.error instanceof ApiError && QUIET.has(q.state.error.code) ? false : POLL_MS),
  });
  const refused = query.error instanceof ApiError;
  const answered = query.error instanceof ApiError && !QUIET.has(query.error.code);
  return {
    // A server refusal drops the items React Query kept from the last good read; offline keeps them.
    items: refused ? [] : (query.data?.items ?? []),
    isPending: query.isPending,
    error: answered ? query.error : null,
  };
}

/** What waits, in plain words; an unknown kind of a newer Leadwright still reads sensibly. */
export function itemSentence(item: AssistantItemView): string {
  const what = item.outputName ?? "an output";
  switch (item.kind) {
    case "output_approval":
      return `proposes ${what} for your approval.`;
    case "assistant_approval":
      return `${what} was approved by an assistant and waits for your confirm.`;
    case "watcher_answer":
      return "proposes an answer to a session it watches.";
    case "message":
      return "wants to send a message and waits for your OK.";
    case "brake":
      return "hit a loop brake and waits for you.";
    case "interrupted":
      return "had a task interrupted and waits for you to start it again.";
    case "card_proposal":
      return "proposes a task card.";
    default:
      return "waits for you.";
  }
}

export function AssistantItems({ items, error }: { items: AssistantItemView[]; error: unknown }) {
  if (items.length === 0 && error === null) return null;
  return (
    <div data-testid="inbox-assistant-items">
      {error !== null && (
        <div className="inbox-banner is-warn" role="status" data-testid="inbox-assistant-items-error">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="inbox-banner-body">
            {error instanceof ApiError && error.code.startsWith("leadwright_state") ? (
              <b>Leadwright's state file could not be read</b>
            ) : (
              <b>What your assistants wait for could not be loaded</b>
            )}
            , so their items are not shown.
          </div>
        </div>
      )}
      {items.map((item) => (
        <div key={item.itemId} className="inbox-banner" role="status" data-testid={`inbox-assistant-item-${item.itemId}`} data-kind={item.kind}>
          <Hand size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="inbox-banner-body">
            <b>{item.assistantName}</b> {itemSentence(item)}
            {item.reason !== null && <span className="text-[var(--muted)]"> {item.reason.slice(0, 300)}</span>}
          </div>
          <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} className="shrink-0 underline" data-testid={`inbox-assistant-item-open-${item.itemId}`}>
            Open assistant
          </Link>
        </div>
      ))}
    </div>
  );
}
