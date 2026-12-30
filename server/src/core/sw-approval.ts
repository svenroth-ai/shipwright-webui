/*
 * sw-approval.ts — a change that stops at `review-approval` waits for a written
 * review nobody here can give. `sw` names only the head it waits on, so the
 * sentence is the WebUI's.
 */
const HEAD_RE = /^[0-9a-f]{40}$/;

/** What to say while a change waits for its approval review; null at any other step. */
export function swApprovalWait(change: { next_step?: string | null; reason?: unknown; delivery?: { status?: string } | null }): string | null {
  if (change.next_step !== "review-approval" || change.delivery?.status === "delivered") return null;
  const head = typeof change.reason === "string" && HEAD_RE.test(change.reason) ? ` of ${change.reason.slice(0, 8)}` : "";
  return `Waiting for the written approval review${head}.`;
}
