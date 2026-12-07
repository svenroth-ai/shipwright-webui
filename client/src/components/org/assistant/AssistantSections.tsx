/*
 * AssistantSections — the assistant page's smaller sheets (assistant-sessions
 * WU 14B, AS-9; Waiting for you by WU 14D, AS-19):
 *
 *   - Doing now: the roster's existing Now line (`GET /api/org/leads`, the
 *     same `NowLine` the org page's lead card shows). A roster that could not
 *     be read says so; only an assistant missing from a roster that was read
 *     is "not measured". Below it the messages between assistants
 *     (`AssistantMessages`, WU 7).
 *   - Waiting for you: this assistant's open items (the Inbox's own query,
 *     `useAssistantItems`), each with the same Approve, Decline and Discuss as
 *     in the Inbox (`AssistantItemActions`, light tone). The page never writes
 *     into a session.
 *   - What it learned: `AssistantLearned.tsx` (WU 10 wired Fold into the
 *     skill; WU 14C edits and removes single lines through the CLI). Its list
 *     falls back to the read-only file when a re-read fails (never a stale list
 *     whose hashes could be offered again; the query key is shared with the lead
 *     card's viewer).
 */

import { useOrgRoster } from "../../../hooks/useOrgRoster";
import { ApiError } from "../../../lib/externalApi";
import { AssistantItemActions } from "../../assistant-items/AssistantItemActions";
import { itemChip, itemSentence, itemTitle, showsReason } from "../../assistant-items/assistantItemModel";
import { useAssistantItems } from "../../assistant-items/useAssistantItems";
import { NowLine } from "../leadNowDisplay";
import { Sheet, SheetNote } from "./assistantBits";
import { AssistantMessages } from "./AssistantMessages";
import { AssistantWakeNow } from "./AssistantWakeNow";

export function AssistantDoingNow({ id }: { id: string }) {
  const roster = useOrgRoster();
  const entry = roster.data?.leads.find((lead) => lead.leadId === id);
  return (
    <Sheet title="Doing now" testId="assistant-doing-now">
      <div className="px-4 py-3">
        {roster.isPending ? (
          <span className="text-[13px] text-[var(--muted)]">Loading…</span>
        ) : entry ? (
          <NowLine now={entry.now} />
        ) : roster.isError ? (
          <span className="text-[13px] text-[var(--muted)]" role="status" data-testid="assistant-doing-now-error">
            What it is doing could not be read right now.
          </span>
        ) : (
          <span className="text-[13px] text-[var(--muted)]" data-testid="assistant-doing-now-unknown">
            not measured
          </span>
        )}
      </div>
      <AssistantWakeNow id={id} />
      {/* The messages between assistants (WU 7, AS-17): read only, nothing shows while there are none. */}
      <AssistantMessages id={id} />
    </Sheet>
  );
}

export function AssistantWaiting({ id }: { id: string }) {
  const { items, error, isPending, unread } = useAssistantItems();
  const mine = items.filter((item) => item.assistantId === id);
  return (
    <Sheet title="Waiting for you" caption="same actions as in the Inbox" testId="assistant-waiting">
      {isPending && mine.length === 0 ? (
        <SheetNote testId="assistant-waiting-loading">Loading…</SheetNote>
      ) : error !== null || unread ? (
        <SheetNote testId="assistant-waiting-error">
          {error instanceof ApiError && error.code.startsWith("leadwright_state")
            ? "Leadwright's state file could not be read, so what this assistant waits on is not shown."
            : "What this assistant waits on could not be loaded."}
        </SheetNote>
      ) : mine.length === 0 ? (
        <SheetNote testId="assistant-waiting-none">Nothing waits for you.</SheetNote>
      ) : (
        mine.map((item) => (
          <div key={item.itemId} className="logentry ax-wait" data-testid={`assistant-waiting-item-${item.itemId}`} data-kind={item.kind}>
            <span className="inbox-dchip is-assistant">{itemChip(item)}</span>
            <span className="le-title [overflow-wrap:anywhere]">
              {itemTitle(item)}
              <span className="block text-[12px] font-normal text-[var(--muted)]">
                {itemSentence(item)}
                {showsReason(item) && ` ${item.reason?.slice(0, 300)}`}
              </span>
              {item.messageText !== null && (
                <span className="block whitespace-pre-wrap text-[12.5px] font-normal [overflow-wrap:anywhere]" data-testid={`assistant-waiting-message-${item.itemId}`}>
                  {item.messageText}
                </span>
              )}
            </span>
            <AssistantItemActions item={item} tone="light" testIdBase={`assistant-waiting-actions-${item.itemId}`} />
          </div>
        ))
      )}
    </Sheet>
  );
}
