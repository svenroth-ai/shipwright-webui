/*
 * AssistantApprovedRun — "N proposals in a row approved", next to the stage of a `proposes` assistant (wake-session
 * WU 9, FR-01.80). A hint for the operator's own, manual switch to `acts`: read only, no button, and nothing switches
 * by itself. The count comes from the page read (`approvedInARow`, server/src/external/org/trust-run.ts); null (another
 * stage, or the items could not be read) and 0 show nothing, so there is no empty claim to misread.
 */

import type { AssistantPageView } from "../../../lib/assistantApi";

export function approvedRunText(count: number): string {
  return `${count} ${count === 1 ? "proposal" : "proposals"} in a row approved`;
}

export function AssistantApprovedRun({ view }: { view: AssistantPageView }) {
  const count = view.approvedInARow;
  if (view.stage !== "proposes" || count === null || count < 1) return null;
  return (
    <span className="text-[12px] text-[var(--muted)]" role="status" data-testid="assistant-approved-run">
      {approvedRunText(count)}
    </span>
  );
}
