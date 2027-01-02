import { buildEntryView } from "./orgProposedView";
import { parseLearningLabel } from "./orgLearningLabel";
import { normalizeLine } from "./orgProposedGrammar";
import { pluginReviewOf } from "./orgPluginReview";
import type { ProposedDecisionEntry } from "./orgDecisionsApi";

export function proposalTitle(entry:ProposedDecisionEntry):string {
  if(entry.presentation?.title)return entry.presentation.title;
  const view=buildEntryView(entry.block,entry.evidence);
  const rule=parseLearningLabel(normalizeLine(view.proposedLine??""));
  const text=pluginReviewOf(entry)?.title || (rule.ok?rule.label.rule:view.proposedLine) || "Proposed decision";
  if(text.length<=80)return text;
  const prefix=text.slice(0,77);
  const end=prefix.lastIndexOf(" ");
  return (end>40?prefix.slice(0,end):prefix).trimEnd()+"…";
}
