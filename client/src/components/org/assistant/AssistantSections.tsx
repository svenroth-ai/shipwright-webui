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
 *     `useAssistantItems`), each as the Inbox's own row card with the same
 *     Approve, Decline and Discuss and the same details. The page never writes
 *     into a session.
 *   - What it learned: `AssistantLearned.tsx` (WU 10 wired Fold into the
 *     skill; WU 14C edits and removes single lines through the CLI). Its list
 *     falls back to the read-only file when a re-read fails (never a stale list
 *     whose hashes could be offered again; the query key is shared with the lead
 *     card's viewer).
 */

import type { ReactNode } from "react";
import { useOrgRoster } from "../../../hooks/useOrgRoster";
import { ApiError } from "../../../lib/externalApi";
import { AssistantItemDialog } from "../../assistant-items/AssistantItemDialog";
import { AssistantItemRow, useOpenAssistantItem } from "../../assistant-items/AssistantItemRow";
import { useAssistantItems } from "../../assistant-items/useAssistantItems";
import { NowLine } from "../leadNowDisplay";
import { Sheet, SheetNote } from "./assistantBits";
import { AssistantMessages } from "./AssistantMessages";
import { AssistantWakeNow } from "./AssistantWakeNow";

export function AssistantDoingNow({ id, compact = false }: { id: string; compact?: boolean }) {
  const roster = useOrgRoster();
  const entry = roster.data?.leads.find((lead) => lead.leadId === id);
  return (
    <Sheet title={compact ? "Activity" : "Doing now"} testId="assistant-doing-now" bare={compact}>
      <div className="org-row">
        {roster.isPending ? (
          <span className="org-muted">Loading…</span>
        ) : entry ? (
          <NowLine now={entry.now} />
        ) : roster.isError ? (
          <span className="org-muted" role="status" data-testid="assistant-doing-now-error">
            What it is doing could not be read right now.
          </span>
        ) : (
          <span className="org-muted" data-testid="assistant-doing-now-unknown">
            not measured
          </span>
        )}
      </div>
      {compact ? <details className="assistant-activity-details"><summary className="assistant-summary-row">Activity details</summary>
        <AssistantWakeNow id={id} /><AssistantMessages id={id}/>
      </details> : <><AssistantWakeNow id={id} /><AssistantMessages id={id}/></>}
    </Sheet>
  );
}

export function AssistantWaiting({ id, extra }: { id: string; extra?: ReactNode }) {
  const { items, error, isPending, unread } = useAssistantItems();
  const { openId, setOpenId } = useOpenAssistantItem();
  const mine = items.filter((item) => item.assistantId === id);
  const open = mine.find((item) => item.itemId === openId);
  const note =
    isPending && mine.length === 0 ? (
      <SheetNote testId="assistant-waiting-loading">Loading…</SheetNote>
    ) : error !== null || unread ? (
      <SheetNote testId="assistant-waiting-error">
        {error instanceof ApiError && error.code.startsWith("leadwright_state")
          ? "Leadwright's state file could not be read, so what this assistant waits on is not shown."
          : "What this assistant waits on could not be loaded."}
      </SheetNote>
    ) : null;
  if (!note && mine.length === 0) {
    return <Sheet title="Needs your attention" testId="assistant-waiting" bare
      caption={!extra && <span data-testid="assistant-waiting-none">All caught up</span>}>{extra}</Sheet>;
  }
  return (
    <Sheet title="Needs your attention" testId="assistant-waiting" bare>
      {extra}
      {note !== null ? (
        <div className="org-card org-rows">{note}</div>
      ) : (
        <div className="flex flex-col gap-2" role="list">
          {mine.map((item) => (
            <AssistantItemRow profile key={item.itemId} item={item} selected={item.itemId === openId} onOpen={() => setOpenId(item.itemId)} />
          ))}
        </div>
      )}
      {/* A sibling of the rows: a portaled dialog bubbles React events up the tree, and a row's click would reopen it. */}
      {note === null && open !== undefined && <AssistantItemDialog profile item={open} onClose={() => setOpenId(null)} />}
    </Sheet>
  );
}
