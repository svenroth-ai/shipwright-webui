import { blockDigest } from "./orgBlockDigest";
import { ORG_API } from "./orgApi";
import { parseProposedDecisions, type ProposedDecisionsResult } from "./orgDecisionsApi";

export const PENDING_LEARNINGS_KEY = ["org", "pending-learnings"] as const;

export async function fetchPendingLearnings(): Promise<ProposedDecisionsResult> {
  const response = await fetch(ORG_API + "/decisions/pending-learnings", { cache: "no-store" });
  if (!response.ok) throw new Error("Pending learning proposals unavailable");
  const { blocks, ambiguous, decisionBlocks, presentation, skipped } = await response.json() as { blocks: string[]; ambiguous: number; decisionBlocks?:string[]; presentation?:Record<string,unknown>; skipped?:ProposedDecisionsResult["skipped"] };
  const entries=blocks.flatMap(parseProposedDecisions).map(entry=>{
    const value=presentation?.[blockDigest(entry.block)];
    if (!value || typeof value!=="object" || !("title" in value) || !("why" in value) ||
        typeof value.title!=="string" || typeof value.why!=="string" || value.title.length>100 || value.why.length>320) return entry;
    return {...entry,presentation:{title:value.title,why:value.why}};
  });
  return { entries, skipped: skipped??{ count: 0, leadIds: [] }, ambiguous, ...(decisionBlocks?{decisionEntries:decisionBlocks.flatMap(parseProposedDecisions)}:{}) };
}
