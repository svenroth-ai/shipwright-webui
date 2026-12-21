/*
 * ChatStatusLine — the one line that says something is happening (FR-01.86, R-6, R-7, R-8).
 *
 * A moving sign, the step Claude is on (replaced by the next, never stacked), and the time since the
 * turn began. The step is the only part a screen reader hears (the polite live region is the feed's own wrapper, mounted for the life of the feed so the first step is announced too); the time is its
 * own leaf, hidden from assistive technology, so a tick is never announced and the feed does not
 * re-render every second. The time is counted from the server's `turnStartedAt`, corrected by the
 * difference between the server's clock and this page's, so a reload does not restart it at zero.
 * Reduced motion (or no `matchMedia`): the sign stands still, the line is complete.
 */
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

import { formatElapsed } from "./chatLiveStep";

/** The time since `startedAt` (server clock), ticking once a second; a leaf so nothing else re-renders. */
export function ChatElapsed({ startedAt, skew }: { startedAt: number; skew: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  return <span className="chat-status-time" data-testid="chat-status-time" aria-hidden="true">{formatElapsed(now + skew - startedAt)}</span>;
}

interface Props {
  step: string;
  /** The server's start of the turn (ms since the epoch), when it is known. */
  startedAt?: number;
  /** The server's clock minus this page's, in ms. */
  skew?: number;
}

export function ChatStatusLine({ step, startedAt, skew = 0 }: Props) {
  return (
    <div className="chat-working" data-testid="chat-working">
      <span className="chat-status-main">
        <LoaderCircle size={14} className="chat-status-sign" aria-hidden="true" data-testid="chat-status-sign" />
        <span className="chat-status-step" data-testid="chat-status-step" title={step}>{step}</span>
      </span>
      {startedAt !== undefined && <ChatElapsed startedAt={startedAt} skew={skew} />}
    </div>
  );
}
