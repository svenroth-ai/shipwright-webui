import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";

import { OrgDecisionsProposedModal } from "../../components/org/OrgDecisionsProposedModal";
import { fetchPendingLearnings, PENDING_LEARNINGS_KEY } from "../../lib/pendingLearningsApi";

export function usePendingLearnings(enabled: boolean) {
  return useQuery({ queryKey: PENDING_LEARNINGS_KEY, queryFn: fetchPendingLearnings, enabled, retry: false, refetchInterval: 30_000 });
}

export function InboxPendingLearnings({ query }: { query: ReturnType<typeof usePendingLearnings> }) {
  const [open, setOpen] = useState(false);
  const count = query.isError ? 0 : query.data?.entries.length ?? 0;
  const ambiguous = !query.isError && (query.data?.ambiguous ?? 0) > 0;
  if (count === 0 && !open && !ambiguous && !query.isError) return null;
  return (
    <div data-testid="inbox-pending-learnings">
      {count > 0 && (
        <div className="inbox-banner is-info">
          <Sparkles size={16} aria-hidden="true" />
          <div className="inbox-banner-body">{count} learning {count === 1 ? "proposal needs" : "proposals need"} your review.</div>
          <button type="button" className="inbox-banner-link" onClick={() => setOpen(true)}>Review learnings</button>
        </div>
      )}
      {ambiguous && <p role="status" className="inbox-banner is-warn">Some learning proposals share an identity. Review the proposed decisions in Org to resolve them.</p>}
      {query.isError && (
        <div className="inbox-banner is-warn" role="status">
          <div className="inbox-banner-body">Could not load pending learning proposals.</div>
          <button type="button" className="inbox-banner-link" onClick={() => void query.refetch()}>Retry</button>
        </div>
      )}
      {open && <OrgDecisionsProposedModal open onOpenChange={setOpen} learningOnly />}
    </div>
  );
}
