import { ORG_API } from "./orgApi";
import { parseProposedDecisions, type ProposedDecisionsResult } from "./orgDecisionsApi";

export const PENDING_LEARNINGS_KEY = ["org", "pending-learnings"] as const;

export async function fetchPendingLearnings(): Promise<ProposedDecisionsResult> {
  const response = await fetch(ORG_API + "/decisions/pending-learnings", { cache: "no-store" });
  if (!response.ok) throw new Error("Pending learning proposals unavailable");
  const { blocks, ambiguous } = await response.json() as { blocks: string[]; ambiguous: number };
  return { entries: blocks.flatMap(parseProposedDecisions), skipped: { count: 0, leadIds: [] }, ambiguous };
}
