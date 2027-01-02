import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";

import { OrgDecisionsProposedModal } from "../../components/org/OrgDecisionsProposedModal";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { fetchPendingLearnings, PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";

export function usePendingLearnings(enabled: boolean) {
  return useQuery({ queryKey: PENDING_LEARNINGS_KEY, queryFn: fetchPendingLearnings, enabled, retry: false, refetchInterval: 30_000 });
}

export function InboxPendingLearnings({ query }: { query: ReturnType<typeof usePendingLearnings> }) {
  const [open, setOpen] = useState(false);
  const entries = query.isError ? [] : query.data?.entries ?? [];
  const decisions = query.isError ? 0 : query.data?.decisionEntries?.length ?? 0;
  const reviews = entries.filter((entry) => pluginReviewOf(entry)?.title).length;
  const learnings = entries.length - reviews;
  const ambiguous = !query.isError && (query.data?.ambiguous ?? 0) > 0;
  const skipped=!query.isError&&(query.data?.skipped.count??0)>0;
  if (entries.length + decisions === 0 && !open && !ambiguous && !skipped && !query.isError) return null;
  return (
    <div data-testid="inbox-pending-learnings">
      {entries.length + decisions > 0 && (
        <div className="inbox-banner is-assistant">
          <Sparkles size={16} aria-hidden="true" />
          <div className="inbox-banner-body">
            {learnings > 0 && <div>{learnings} learning {learnings === 1 ? "proposal needs" : "proposals need"} your review.</div>}
            {decisions > 0 && <div>{decisions} decision {decisions===1?"proposal needs":"proposals need"} your review.</div>}
            {reviews > 0 && <div>{reviews} plugin {reviews === 1 ? "review request is" : "review requests are"} pending.</div>}
          </div>
          <button type="button" className="inbox-banner-link" onClick={() => setOpen(true)}>
            {decisions>0?"Review proposals":reviews === 0 ? "Review learnings" : learnings === 0 ? "Review plugin requests" : "Review proposals"}
          </button>
        </div>
      )}
      {skipped&&<div className="inbox-banner is-warn" role="status"><div className="inbox-banner-body">Some proposals could not be safely read.</div><button type="button" className="inbox-banner-link" onClick={()=>setOpen(true)}>Review details</button></div>}
      {ambiguous && <p role="status" className="inbox-banner is-warn">Some proposals share an identity and cannot be safely reviewed until that is corrected.</p>}
      {query.isError && (
        <div className="inbox-banner is-warn" role="status">
          <div className="inbox-banner-body">Could not load pending proposals.</div>
          <button type="button" className="inbox-banner-link" onClick={() => void query.refetch()}>Retry</button>
        </div>
      )}
      {open && <OrgDecisionsProposedModal open onOpenChange={setOpen} learningOnly includeDecisions />}
    </div>
  );
}
