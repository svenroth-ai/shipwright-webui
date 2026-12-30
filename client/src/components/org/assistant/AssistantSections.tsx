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

import { useQueryClient } from "@tanstack/react-query";
import { itemKeys } from "../../../lib/itemsApi";
import type { ReactNode } from "react";
import { useOrgRoster } from "../../../hooks/useOrgRoster";
import { ApiError } from "../../../lib/externalApi";
import { AssistantItemDialog } from "../../assistant-items/AssistantItemDialog";
import { AssistantItemRow, useOpenAssistantItem } from "../../assistant-items/AssistantItemRow";
import { useAssistantItems } from "../../assistant-items/useAssistantItems";
import { NowLine } from "../leadNowDisplay";
import { ProfileRowContent, Sheet, SheetNote } from "./assistantBits";
import { Activity, ArrowRight, ClipboardCheck, History } from "lucide-react";
import { itemChip, itemSentence, itemTitle } from "../../assistant-items/assistantItemModel";
import { AssistantMessages } from "./AssistantMessages";
import { AssistantWakeNow } from "./AssistantWakeNow";

export function AssistantDoingNow({ id, compact = false, studio = false, history }: { id: string; compact?: boolean; studio?: boolean; history?: ReactNode }) {
  const roster = useOrgRoster();
  const entry = roster.data?.leads.find((lead) => lead.leadId === id);
  const current = (<div className="org-row assistant-activity-now"><Activity size={18} className="assistant-row-icon" aria-hidden="true"/>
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
      </div>);
  if (studio) return <section className="studio-activity-summary" data-testid="assistant-doing-now" aria-label="Activity">
    {current}
    <details className="studio-activity-history"><summary><History size={16} aria-hidden="true"/> Activity history</summary>
      <AssistantWakeNow id={id}/><AssistantMessages id={id}/>
      {history && <details className="assistant-activity-details"><summary className="assistant-summary-row"><ProfileRowContent icon={History} title="Earlier activity" description="Completed work and follow-ups"/></summary>{history}</details>}
    </details>
  </section>;
  return (
    <Sheet title={compact ? "Activity" : "Doing now"} testId="assistant-doing-now" bare={compact}>
      {current}
      {compact ? <details className="assistant-activity-details"><summary className="assistant-summary-row"><ProfileRowContent icon={Activity} title="Activity details" description="Runs and assistant messages" /></summary>
        <AssistantWakeNow id={id} /><AssistantMessages id={id}/>
      </details> : <><AssistantWakeNow id={id} /><AssistantMessages id={id}/></>}
      {history && <details className="assistant-activity-details"><summary className="assistant-summary-row"><ProfileRowContent icon={History} title="Earlier activity" description="Completed work and follow-ups" /></summary>{history}</details>}
    </Sheet>
  );
}

export function AssistantWaiting({ id, extra, secondary, studioFallback }: { id: string; extra?: ReactNode; secondary?: ReactNode; studioFallback?: ReactNode }) {
  const { items, error, isPending, unread } = useAssistantItems();
  const qc = useQueryClient();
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
  if (studioFallback !== undefined) {
    const priority = note === null ? mine[0] : undefined;
    const approval = priority?.kind === "output_approval";
    return <section className="studio-priority" data-testid="assistant-waiting" aria-label="Needs your attention">
      {priority ? <>
        <div className="studio-priority-copy">
          <p className="studio-eyebrow"><ClipboardCheck size={18} aria-hidden="true"/>{approval ? "Waiting for your approval" : itemChip(priority)}</p>
          <h2>{itemTitle(priority)}</h2>
          <p>{priority.assistantName} {itemSentence(priority)}</p>
        </div>
        <button type="button" className="btn-primary studio-primary" data-testid={`inbox-assistant-item-title-${priority.itemId}`} onClick={()=>setOpenId(priority.itemId)}>
          {approval ? "Review output" : "Review details"} <ArrowRight size={17} aria-hidden="true"/>
        </button>
      </> : <>
        {note ? <>{note}{!isPending && <button type="button" className="btn-outline studio-primary" onClick={()=>void qc.invalidateQueries({queryKey:itemKeys.list})}>Try again</button>}</> : <><span data-testid="assistant-waiting-none" className="sr-only">All caught up</span>{studioFallback}</>}
      </>}
      {mine.length > 1 && <details className="studio-more-decisions"><summary>{mine.length-1} more waiting for you</summary>
        <div role="list">{mine.slice(1).map(item=><AssistantItemRow profile key={item.itemId} item={item} selected={item.itemId === openId} onOpen={()=>setOpenId(item.itemId)} />)}</div>
      </details>}
      {note === null && open !== undefined && <AssistantItemDialog profile item={open} onClose={()=>setOpenId(null)} />}
    </section>;
  }
  if (!note && mine.length === 0) {
    return <Sheet title="Needs your attention" testId="assistant-waiting" bare
      caption={!extra && !secondary && <span data-testid="assistant-waiting-none">All caught up</span>}>{extra}{secondary}</Sheet>;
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
      {secondary}
      {/* A sibling of the rows: a portaled dialog bubbles React events up the tree, and a row's click would reopen it. */}
      {note === null && open !== undefined && <AssistantItemDialog profile item={open} onClose={() => setOpenId(null)} />}
    </Sheet>
  );
}
