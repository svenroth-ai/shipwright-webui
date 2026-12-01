/*
 * AssistantSections — the assistant page's smaller sheets (assistant-sessions
 * WU 14B, AS-9):
 *
 *   - Doing now: the roster's existing Now line (`GET /api/org/leads`, the
 *     same `NowLine` the org page's lead card shows).
 *   - Waiting for you: a placeholder; the items with Approve, Decline and
 *     Discuss arrive with WU 14D (the page never writes into a session).
 *   - What it learned: the assistant's learnings file, read-only, through the
 *     existing `GET /api/org/leads/:id/learnings`; "Fold into the skill" is
 *     placed and wired by WU 10, editing a line by WU 14C.
 */

import { useQuery } from "@tanstack/react-query";

import { ApiError } from "../../../lib/externalApi";
import { fetchLeadLearnings } from "../../../lib/orgApi";
import { useOrgRoster } from "../../../hooks/useOrgRoster";
import { DocumentMarkdown } from "../../external/SmartViewer/DocumentMarkdown";
import { NowLine } from "../leadNowDisplay";
import { LaterButton, Sheet, SheetNote } from "./assistantBits";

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

export function AssistantLearned({ id }: { id: string }) {
  const learnings = useQuery({
    queryKey: ["org", "lead-learnings", id],
    queryFn: () => fetchLeadLearnings(id),
    retry: false,
  });
  const missing = learnings.error instanceof ApiError && learnings.error.status === 404;

  return (
    <Sheet title="What it learned" testId="assistant-learned">
      {learnings.isPending ? (
        <SheetNote testId="assistant-learned-loading">Loading…</SheetNote>
      ) : missing || (learnings.data !== undefined && learnings.data.trim() === "") ? (
        <SheetNote testId="assistant-learned-empty">Nothing learned yet.</SheetNote>
      ) : learnings.isError ? (
        <SheetNote testId="assistant-learned-error">
          Couldn't read what it learned: {learnings.error instanceof Error ? learnings.error.message : "unknown error"}
        </SheetNote>
      ) : (
        <div className="max-h-[320px] overflow-y-auto px-4 py-3 text-[13px]" data-testid="assistant-learned-text">
          <DocumentMarkdown text={learnings.data} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-2.5 text-[12px] text-[var(--muted)]">
        <LaterButton label="Fold into the skill" ariaLabel="Fold into the skill" testId="assistant-fold" icon={false} />
        <span>A skill change: the skill check reviews it, you confirm.</span>
      </div>
    </Sheet>
  );
}
