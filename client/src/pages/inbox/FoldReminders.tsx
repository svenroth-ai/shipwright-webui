/*
 * FoldReminders — the Inbox's reminder to review what an assistant learned
 * (assistant-sessions WU 10; AS-16, decision 10: "the inbox reminds from 5
 * lines").
 *
 * Source: the open `learning_fold` items of Leadwright's state file
 * (`GET /api/org/learning-fold-reminders`, no CLI call). Leadwright keeps
 * exactly one open per assistant while it has five or more lines not folded
 * yet, so the threshold is Leadwright's own. Each reminder links to the
 * assistant's page to mark lines as reviewed; the Inbox itself changes
 * nothing and never writes into a session.
 *
 * Presence gating: no state file (404 `leadwright_absent`) shows nothing; a
 * state file that cannot be read is said as such (broken is not absent). A
 * request that never reached the server adds no banner of its own.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertTriangle, Sparkles } from "lucide-react";

import { ApiError } from "../../lib/externalApi";
import { BannerLabel } from "./BannerLabel";
import { fetchFoldReminders, learningKeys, type LearningFoldReminderView } from "../../lib/learningsApi";

/** Re-read with the rest of the Inbox: a tick or a page visit can open a reminder at any time. */
const POLL_MS = 30_000;
/**
 * No state file yet: Leadwright may be set up while the Inbox stays open, so the answer is re-read slowly (a plain file
 * check on the server, no process) instead of only on the next page visit or window focus (WU 14C, from the WU 10 review).
 */
const ABSENT_POLL_MS = 300_000;
/**
 * Answers that mean "no Leadwright surface here", not "Leadwright is broken": no state file, or a server bound beyond
 * loopback/Tailscale, where every /api/org route answers host_not_allowed. The Inbox polls this for every user, so
 * neither may turn into a standing warning. Only host_not_allowed is permanent, so only it stops the polling.
 */
const QUIET = new Set(["leadwright_absent", "host_not_allowed"]);

export function useFoldReminders(): { reminders: LearningFoldReminderView[]; error: unknown; isPending: boolean } {
  const query = useQuery({
    queryKey: learningKeys.reminders,
    queryFn: fetchFoldReminders,
    retry: false,
    refetchInterval: (q) => {
      const err = q.state.error;
      if (!(err instanceof ApiError)) return POLL_MS;
      if (err.code === "host_not_allowed") return false;
      return err.code === "leadwright_absent" ? ABSENT_POLL_MS : POLL_MS;
    },
  });
  // Only an answer from the server counts: a quiet answer hides everything, any other refusal is said. A request that
  // never reached the server (offline) is the rest of the Inbox's problem too and adds no banner of its own.
  const refused = query.error instanceof ApiError;
  const answered = query.error instanceof ApiError && !QUIET.has(query.error.code);
  return {
    // A server refusal (absent, broken) drops the reminders React Query kept from the last good read; offline keeps them.
    reminders: refused ? [] : (query.data?.reminders ?? []),
    isPending: query.isPending,
    error: answered ? query.error : null,
  };
}

export function FoldReminders({ reminders, error }: { reminders: LearningFoldReminderView[]; error: unknown }) {
  if (reminders.length === 0 && error === null) return null;
  return (
    <div data-testid="inbox-fold-reminders">
      {error !== null && (
        <div className="inbox-banner is-warn" role="status" data-testid="inbox-fold-reminders-error">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="inbox-banner-body">
            {error instanceof ApiError && error.code.startsWith("leadwright_state") ? (
              <b>Leadwright's state file could not be read</b>
            ) : (
              <b>Leadwright's reminders could not be loaded</b>
            )}
            , so reminders to review what an assistant learned are not shown.
          </div>
        </div>
      )}
      {reminders.map((r) => (
        <div key={r.itemId} className="inbox-banner is-info" role="status" data-testid={`inbox-fold-reminder-${r.assistantId}`}>
          <Sparkles size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="inbox-banner-body">
            <b>{r.assistantName}</b> has five or more learnings awaiting review.
          </div>
          <Link to={`/org/assistants/${encodeURIComponent(r.assistantId)}?tab=learning&review=confirmed`} state={{ from: "/inbox" }} className="inbox-banner-link" aria-label="Open to review learnings" data-testid={`inbox-fold-reminder-open-${r.assistantId}`}>
            <BannerLabel full="Open to review" short="Review" />
          </Link>
        </div>
      ))}
    </div>
  );
}
