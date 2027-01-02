/*
 * OrgDecisionsProposedModal — the shared-documents block's fifth tile
 * (FR-01.71 (F), iterate-2026-09-06-decisions-proposed-countersign). Unlike
 * the other four tiles' generic `OrgDocViewerModal` (view-only by its own
 * doc comment — "never a write path"), this is a DEDICATED, write-capable
 * modal: it lists `decisions-proposed.md`'s parsed entries and gives each
 * one a Countersign button.
 *
 * Design Notes:
 *   - An empty file (no entries) shows an explicit "no decisions waiting"
 *     state — never a blank modal.
 *   - `409 duplicate_proposal_identity` reads as "two proposals share an
 *     identity, resolve by hand" — distinct wording from every other
 *     failure, since it names a data problem the PO must fix by hand, not a
 *     transient error to retry.
 *   - An idempotent retry that finds the entry already logged (`404` after
 *     someone else countersigned it moments ago, or the success response's
 *     own `alreadyCountersigned: true`) shows the existing ADR number and
 *     is rendered as a QUIET state, never as an error banner.
 *   - On a fresh success, both this list and the `decision_log.md` tile
 *     refresh — the PO sees the new ADR number without re-opening either
 *     modal. E2E-fix: the refetch this triggers removes the entry from the
 *     server's list (it really is gone from decisions-proposed.md) faster
 *     than a human — or a real-browser test — can observe the "done" banner
 *     that same click produced, so a just-countersigned entry stays pinned
 *     in view (via `settled`) showing its ADR number until the modal is
 *     closed, instead of vanishing mid-render.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, BookOpen, CheckCircle2, ChevronLeft, ChevronRight, FileQuestion, Inbox, Loader2 } from "lucide-react";

import { fetchProposedDecisions, type ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import { isLearningEntry } from "./DecisionEntryDetail";
import { DecisionReviewIndex, type SavedLearningTopics } from "./DecisionReviewIndex";
import { fetchPendingLearnings, PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";
import { fetchRejectedKeys } from "../../lib/orgRejectApi";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { decisionKeyOf } from "../../lib/orgDecisionKey";
import { ApiError } from "../../lib/externalApi";
import { DecisionEntryRow } from "./DecisionEntryRow";
import { OrgViewerDialog } from "./OrgViewerDialog";
import { SkippedEntriesNotice } from "./SkippedEntriesNotice";
import { blockDigest } from "../../lib/orgBlockDigest";
import { useDecisionActions, entryKeys } from "./useDecisionActions";

interface Props {
  open: boolean;
  learningOnly?: boolean;
  includeDecisions?: boolean;
  /** Profile reviews use the same rows and decision actions, scoped to one assistant. */
  assistantId?: string;
  hideEmpty?: boolean;
  inline?: boolean;
  inlineAction?: ReactNode;
  savedTopics?: SavedLearningTopics;
  preferredKind?: "learning" | "plugin";
  onOpenChange: (open: boolean) => void;
}

export function OrgDecisionsProposedModal({ open, onOpenChange, learningOnly = false, includeDecisions=false, assistantId, hideEmpty = false, inline = false, preferredKind, inlineAction, savedTopics }: Props) {
  const { data: result, isLoading, error, refetch } = useQuery({
    queryKey: learningOnly ? PENDING_LEARNINGS_KEY : ["org", "decisions-proposed"],
    queryFn: learningOnly ? fetchPendingLearnings : fetchProposedDecisions,
    enabled: open,
    retry: false,
  });

  const data = useMemo(()=>result ? [...result.entries,...(includeDecisions?result.decisionEntries??[]:[])] : undefined,[result,includeDecisions]);
  const paged = inline || includeDecisions;
  const leadIds = [...new Set((data ?? []).map((e) => e.leadId))];
  const { data: rejectedByLead } = useQuery({
    queryKey: ["org", "decisions-rejected-keys", leadIds.join(",")],
    queryFn: () => fetchRejectedKeys(leadIds),
    enabled: open && leadIds.length > 0,
    retry: false,
  });
  const isRepeat = (e: ProposedDecisionEntry) => {
    const key = decisionKeyOf(e.block);
    return key !== null && (rejectedByLead?.[e.leadId] ?? []).some((r) => r.key === key && r.entryTimestamp !== e.timestamp);
  };

  const notFound = error instanceof ApiError && error.status === 404;
  const { statusFor, settled, notice, handleReject, handleCountersign } = useDecisionActions(refetch);

  const allEntries = data ?? [];
  // Row identity = (timestamp, lead, ordinal) - not the list position - and every row carries the digest of its block,
  // so a status belongs to one VERSION of a proposal and a rewritten proposal never inherits the old verdict.
  const keys = useMemo(() => entryKeys(allEntries), [allEntries]);
  const digests = useMemo(() => allEntries.map((e) => blockDigest(e.block)), [allEntries]);
  // Rows present when the window first loaded are the ones the operator opened; a row that shows up later (a new or
  // rewritten proposal, e.g. under a fresh timestamp) must be read and acknowledged before it can be decided.
  const baseline = useRef<Map<string,string> | null>(null);
  useEffect(() => {
    if (!open) baseline.current = null;
  }, [open]);
  if (open && baseline.current === null && data !== undefined) baseline.current = new Map(keys.map((key,index)=>[key,digests[index]]));
  const rows = allEntries.map((entry, i) => ({ entry, key: keys[i], status: statusFor(keys[i], entry, digests[i]), appeared: baseline.current !== null && baseline.current.get(keys[i]) !== digests[i] }));
  const visibleRows = rows.filter(r => r.status.kind !== "rejected" && (!assistantId || r.entry.leadId === assistantId));
  const liveDigest = new Map(rows.map((r, i) => [r.key, digests[i]]));
  // A settled entry the server has already dropped from its list (the common case) stays pinned here; one still
  // present with the SAME version is already covered by its live row, so it is excluded to avoid rendering it twice.
  const settledExtras = Object.values(settled).filter(s => liveDigest.get(s.key) !== s.digest && (!assistantId || s.entry.leadId === assistantId));

  const [selectedReview, setSelectedReview] = useState<string>();
  const [drilledIn,setDrilledIn]=useState(preferredKind==="plugin");
  const inlinePanel=useRef<HTMLElement>(null);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  useEffect(() => {setSelectedReview(undefined);setDrilledIn(preferredKind==="plugin");}, [preferredKind]);
  const orderedRows = inline && preferredKind ? [...visibleRows].sort((left,right)=>{
    const preferred=(entry:ProposedDecisionEntry)=>(pluginReviewOf(entry)!==null)===(preferredKind==="plugin");
    return Number(preferred(right.entry))-Number(preferred(left.entry));
  }) : visibleRows;
  // Keep a visited row mounted while paging so its note, editor and reject confirmation
  // survive navigation. Live selections retain their row identity across reorders and rewrites;
  // a receipt of an older version has a separate identity whenever that row is live again.
  const unorderedReviewRows = [
    ...orderedRows.map(row => ({ ...row, reviewId: row.key })),
    ...settledExtras.map(row => ({ ...row, appeared: false, reviewId: liveDigest.has(row.key) ? row.key + "|settled|" + row.digest : row.key })),
  ];
  const order = useRef<{kind: typeof preferredKind; ids: string[]}>({kind:preferredKind, ids:[]});
  if (order.current.kind !== preferredKind) order.current = {kind:preferredKind, ids:[]};
  const available = new Set(unorderedReviewRows.map(row=>row.reviewId));
  const known = new Set(order.current.ids);
  order.current.ids = [...order.current.ids, ...unorderedReviewRows.filter(row=>!known.has(row.reviewId)).map(row=>row.reviewId)];
  const previousIndex = selectedReview === undefined ? -1 : order.current.ids.indexOf(selectedReview);
  // Keep removed identities in the local order until the review closes. A rejection
  // can then advance to the next surviving row even across multiple renders.
  const fallbackId = previousIndex < 0 ? undefined :
    order.current.ids.slice(previousIndex + 1).find(id=>available.has(id)) ??
    order.current.ids.slice(0, previousIndex).reverse().find(id=>available.has(id));
  const position = new Map(order.current.ids.map((id,index)=>[id,index]));
  const reviewRows = [...unorderedReviewRows].sort((left,right)=>position.get(left.reviewId)!-position.get(right.reviewId)!);
  const activeId = selectedReview && available.has(selectedReview) ? selectedReview : fallbackId;
  const reviewIndex = Math.max(0, reviewRows.findIndex(row => row.reviewId === activeId));
  const currentReview = reviewRows[reviewIndex];
  const groupOverview=inline && includeDecisions && !drilledIn && reviewRows.length>1;
  const currentReviewId = currentReview?.reviewId;
  useEffect(() => {
    if (paged && currentReviewId && selectedReview !== currentReviewId) setSelectedReview(currentReviewId);
  }, [paged, currentReviewId, selectedReview]);
  const remaining = visibleRows.filter(row => row.status.kind !== "done" && row.status.kind !== "resolved-elsewhere").length;
  const nextIndex = reviewIndex + 1;
  function selectReview(index: number) {
    const next = reviewRows[index];
    if (!next) return;
    setVisited(previous => new Set([...previous, ...(currentReview ? [currentReview.reviewId] : []), next.reviewId]));
    setSelectedReview(next.reviewId);
    setDrilledIn(true);
    if(groupOverview)requestAnimationFrame(()=>inlinePanel.current?.querySelector<HTMLElement>("[data-testid='org-decisions-proposed-list'] > li:not([hidden])")?.focus());
  }
  const shownRows = paged ? orderedRows.filter(row => {
    const id = row.key;
    return id === currentReview?.reviewId || visited.has(id);
  }) : orderedRows;
  const hasOtherDecisions=includeDecisions && (result?.decisionEntries??[]).some(entry=>!assistantId||entry.leadId===assistantId);
  const hasPluginReview = learningOnly && (visibleRows.some(({ entry }) => pluginReviewOf(entry) !== null)
    || settledExtras.some(({ entry }) => pluginReviewOf(entry) !== null));
  const empty = !isLoading && !error && data !== undefined && visibleRows.length === 0 && settledExtras.length === 0;
  const content = (
    <div className={inline ? "profile-learning-review-body" : "min-h-0 flex-1 overflow-auto p-4"}>
            <div role="status" aria-live="polite" className="text-[12px]" data-testid="org-decisions-proposed-notice">{notice}</div>
            {!error && <SkippedEntriesNotice skipped={result?.skipped} />}
            {!error && !!result?.ambiguous && <p role="status" className="org-meta">{result.ambiguous} proposal {result.ambiguous===1?"identity is":"identities are"} ambiguous. Those proposals cannot be safely reviewed yet.</p>}
            {isLoading && (
              <div className="flex h-full items-center justify-center text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-decisions-proposed-loading">
                <Loader2 size={16} className="mr-2 animate-spin" /> Loading…
              </div>
            )}
            {!isLoading && notFound && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-decisions-proposed-not-found">
                <FileQuestion size={20} aria-hidden="true" />
                <span>decisions-proposed.md doesn't exist yet.</span>
              </div>
            )}
            {!isLoading && error && !notFound && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-error, #DC2626)" }} data-testid="org-decisions-proposed-error">
                <AlertCircle size={20} aria-hidden="true" />
                <span>{learningOnly ? "Could not load pending proposals." : `Couldn’t load decisions-proposed.md: ${error instanceof Error ? error.message : "unknown error"}`}</span>
                {inline && <button type="button" className="btn-outline btn-row-level" onClick={()=>void refetch()}>Retry</button>}
              </div>
            )}
            {empty && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="org-decisions-proposed-empty">
                <CheckCircle2 size={20} aria-hidden="true" />
                <span>{learningOnly ? includeDecisions?"No proposals waiting.":"No learning proposals waiting." : "No decisions waiting."}</span>
              </div>
            )}
            {!isLoading && !error && data !== undefined && (visibleRows.length > 0 || settledExtras.length > 0) && (
              <>
              {includeDecisions&&(!inline||groupOverview)&&<DecisionReviewIndex rows={reviewRows} current={groupOverview?undefined:currentReview?.reviewId} onSelect={selectReview} compact={inline} overview={groupOverview} savedTopics={savedTopics}/>}
              {inline&&includeDecisions&&!groupOverview&&reviewRows.length>1&&<button className="btn-outline btn-row-level mb-2" type="button" onClick={()=>{setDrilledIn(false);requestAnimationFrame(()=>inlinePanel.current?.querySelector<HTMLElement>("[aria-label^='Proposals by'] summary")?.focus());}}>Back to groups</button>}
              <ul className="flex flex-col gap-3" hidden={groupOverview} data-testid="org-decisions-proposed-list">
                {shownRows.map(({ entry, key, status, appeared }) => (
                  <DecisionEntryRow
                    key={key}
                    rowKey={key}
                    entry={entry}
                    status={status}
                    appeared={appeared}
                    compactLearning={learningOnly && (isLearningEntry(entry.block)||pluginReviewOf(entry)!==null)}
                    profileReview={inline}
                    hidden={groupOverview || paged && currentReview?.reviewId !== key}
                    onCountersign={(line, note) => { if (paged) selectReview(reviewIndex); void handleCountersign(key, entry, line, note); }}
                    onReject={(reason) => { if (paged) selectReview(reviewIndex); void handleReject(key, entry, reason); }}
                    isRepeat={isRepeat(entry)}
                  />
                ))}
                {settledExtras.filter(s => { const id = liveDigest.has(s.key) ? s.key + "|settled|" + s.digest : s.key; return !paged || currentReview?.reviewId === id || visited.has(id); }).map((s) => (
                  <DecisionEntryRow
                    key={`settled|${s.key}|${s.digest}`}
                    rowKey={liveDigest.has(s.key) ? `${s.key}|settled` : s.key}
                    entry={s.entry}
                    status={s.status}
                    compactLearning={learningOnly && (isLearningEntry(s.entry.block)||pluginReviewOf(s.entry)!==null)}
                    profileReview={inline}
                    hidden={groupOverview || paged && currentReview?.reviewId !== (liveDigest.has(s.key) ? s.key + "|settled|" + s.digest : s.key)}
                    onCountersign={() => {}}
                    onReject={() => {}}
                    isRepeat={false}
                  />
                ))}
              </ul>
              </>
            )}
            {paged && !groupOverview && reviewRows.length > 1 && <nav className="learning-review-pagination" aria-label="Review proposals">
              <button type="button" aria-label="Previous proposal" disabled={reviewIndex === 0} onClick={() => selectReview(reviewIndex - 1)}><ChevronLeft size={18} aria-hidden="true"/></button>
              <span role="status">{currentReview?.status.kind === "done" ? remaining + " left to review" : (reviewIndex + 1) + " of " + reviewRows.length}</span>
              <button type="button" aria-label="Next proposal" disabled={nextIndex >= reviewRows.length} onClick={() => selectReview(nextIndex)}><ChevronRight size={18} aria-hidden="true"/></button>
            </nav>}
          </div>
  );
  if (inline && hideEmpty && empty && !inlineAction && !notice && !result?.skipped.count && !result?.ambiguous) return null;
  if (inline) return <section ref={inlinePanel} className="org-panel profile-learning-review" aria-label="Review learnings">
    <header className="profile-learning-header">
      <h2 className="profile-learning-title"><BookOpen size={18} aria-hidden="true"/>{hasPluginReview || hasOtherDecisions ? "Review proposals" : remaining ? remaining===1?"New learning":"New learnings" : "Learning review"}</h2>
      {inlineAction}
    </header>
    {content}
  </section>;
  return (
    <OrgViewerDialog leadwrightForm surfaceClassName="decision-review-surface"
      open={open}
      onOpenChange={onOpenChange}
      testId="org-decisions-proposed-modal"
      closeTestId="org-decisions-proposed-close"
      title={hasPluginReview || hasOtherDecisions ? "Pending proposals" : learningOnly ? "Pending learnings" : "Pending decisions"}
      subtitle={hasOtherDecisions ? "Learning and decision proposals for your review." : hasPluginReview ? "Plugin review requests and learning proposals." : learningOnly ? "Learning proposals for your review." : "Review proposed wording and evidence before deciding."}
      size="max-h-[80vh] w-[min(900px,92vw,var(--safe-w))]"
      icon={<Inbox size={14} className="shrink-0 text-[var(--color-accent,#857568)]" aria-hidden="true" />}
    >
      {content}
    </OrgViewerDialog>
  );
}
