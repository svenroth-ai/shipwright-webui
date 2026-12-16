import { decisionKeyOf } from "./orgDecisionKey";
import { buildEntryView, type EntryView } from "./orgProposedView";
import type { ProposedDecisionEntry } from "./orgDecisionsApi";

// Mirror the typed Leadwright proposal shape used by the server.
const KEY = /^plugin-review\.[0-9a-f]{24}$/;
const LOOKALIKE = /^\s*plugin\s+review\s+only\b/i;
const PREFIX = "Plugin review only (no policy change): ";

export function pluginReviewOf(entry: ProposedDecisionEntry, view: EntryView = buildEntryView(entry.block, entry.evidence)): { title: string | null } | null {
  const key = decisionKeyOf(entry.block);
  const { proposedLine, source, evidenceQuote } = view;
  if (!key?.toLowerCase().startsWith("plugin-review.") && !LOOKALIKE.test(proposedLine ?? "")) return null;
  const title = proposedLine?.startsWith(PREFIX) ? proposedLine.slice(PREFIX.length) : "";
  return { title: key !== null && KEY.test(key) && title && source.kind === "known" && evidenceQuote !== null ? title : null };
}
