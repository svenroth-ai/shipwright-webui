/*
 * AssistantSections — the assistant page's smaller sheets (assistant-sessions
 * WU 14B, AS-9):
 *
 *   - Doing now: the roster's existing Now line (`GET /api/org/leads`, the
 *     same `NowLine` the org page's lead card shows).
 *   - Waiting for you: a placeholder; the items with Approve, Decline and
 *     Discuss arrive with WU 14D (the page never writes into a session).
 *   - What it learned: `AssistantLearned.tsx` (WU 10 wired Fold into the
 *     skill; editing a line arrives with WU 14C).
 */

import { useOrgRoster } from "../../../hooks/useOrgRoster";
import { NowLine } from "../leadNowDisplay";
import { Sheet, SheetNote } from "./assistantBits";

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
        ) : (
          <span className="text-[13px] text-[var(--muted)]" data-testid="assistant-doing-now-unknown">
            not measured
          </span>
        )}
      </div>
    </Sheet>
  );
}

export function AssistantWaiting() {
  return (
    <Sheet title="Waiting for you" caption="same actions as in the Inbox" testId="assistant-waiting">
      <SheetNote testId="assistant-waiting-placeholder">
        Not shown here yet: what this assistant waits on, with Approve, Decline and Discuss, arrives with a later update.
      </SheetNote>
    </Sheet>
  );
}
