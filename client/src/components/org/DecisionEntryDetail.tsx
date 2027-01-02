/*
 * DecisionEntryDetail — the structured, read-only body of one proposed entry
 * (campaign shadow-proposals-webui, W2): proposed line, lead, beat, evidence
 * pointer, and each quote as its own element with its source. Quote and
 * pointer text is lead-written free text: it is rendered as PLAIN TEXT only
 * (React text nodes, never markdown/HTML). Split out of DecisionEntryRow to
 * stay under the 300-line convention.
 */
import type { ReactNode } from "react";
import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";
import { buildEntryView, describeSource, type SourceRef } from "../../lib/orgProposedView";
import { decisionKeyOf } from "../../lib/orgDecisionKey";
import { isLearningKey, normalizeDecisionKey, parseLearningLabel } from "../../lib/orgLearningLabel";
import { normalizeLine } from "../../lib/orgProposedGrammar";
import { DocumentMarkdown } from "../external/SmartViewer/DocumentMarkdown";
import { LearningLabelView } from "./LearningLabelView";
import { blockDigest } from "../../lib/orgBlockDigest";
import { OriginalObservationView } from "./OriginalObservationView";
import { OperatorWordsEvidence } from "./OperatorWordsEvidence";
import { pluginReviewOf } from "../../lib/orgPluginReview";
import { LearningSourceSummary } from "./LearningSourceSummary";

const MUTED = { color: "var(--color-muted, #6b7280)" } as const;

export function SourceLabel({ source, testId }: { source: SourceRef; testId: string }) {
  return (
    <span data-testid={testId} data-source={source.kind} className="break-words">
      {describeSource(source)}
      {source.kind === "unknown" && (
        <span className="ml-1 font-mono">({source.raw ?? "none given"})</span>
      )}
    </span>
  );
}

/** A learning proposal (leadwright #153): its decisionKey starts with `learning.`. */
export function isLearningEntry(block: string): boolean {
  const key = decisionKeyOf(block);
  return key !== null && isLearningKey(normalizeDecisionKey(key));
}

/** The canonical pointer of a decision-record source, as the server resolves it. */
function recordPointer(s: SourceRef): { form: "rejected" | "decision"; pointer: string } | null {
  if (s.kind === "rejected") return { form: "rejected", pointer: `rejected:${s.time}/${s.lead}` };
  if (s.kind === "decision") return { form: "decision", pointer: `decision:${s.adr.startsWith("D") ? s.adr : "ADR-" + s.adr}` };
  return null;
}

export function DecisionEntryDetail({ rowKey, entry, labelId, lineSlot, showOriginal, compactLearning = false, profileReview = false, destinationSlot, secondaryAction }: { rowKey: string; entry: ProposedDecisionEntry; labelId: string; showOriginal?: boolean; compactLearning?: boolean; profileReview?: boolean; destinationSlot?: ReactNode; secondaryAction?: ReactNode; /** Replaces the proposed line (the line editor). */ lineSlot?: ReactNode }) {
  const view = buildEntryView(entry.block, entry.evidence);
  const quotesId = `${labelId}-quotes`;
  const record = recordPointer(view.source);
  const review = pluginReviewOf(entry, view);
  const learning = view.fenced && !!view.proposedLine && isLearningEntry(entry.block);
  const parsed = compactLearning && learning && view.proposedLine ? parseLearningLabel(normalizeLine(view.proposedLine)) : null;
  const label = parsed?.ok ? parsed.label : undefined;
  const title=learning&&compactLearning&&!lineSlot?(entry.presentation?.title?.trim()||label?.rule):undefined;

  const provenance = (
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12px]" style={MUTED}>
        <dt>Lead</dt>
        <dd data-testid={`org-decisions-proposed-lead-${rowKey}`}>{entry.leadId}</dd>
        <dt>Proposed</dt><dd><time dateTime={entry.timestamp}>{entry.timestamp}</time></dd>
        {view.beat !== null && (
          <>
            <dt>Beat</dt>
            <dd data-testid={`org-decisions-proposed-beat-${rowKey}`}>{view.beat}</dd>
          </>
        )}
        {compactLearning && label && <><dt>Priority</dt><dd>{label.importance}/5</dd></>}
        {label?.pinned && <><dt>Pinned</dt><dd>Yes</dd></>}
        {label?.replaces && <><dt>Replaces</dt><dd>{label.replaces}</dd></>}
        <dt>Evidence</dt>
        <dd>
          <SourceLabel source={view.source} testId={`org-decisions-proposed-evidence-${rowKey}`} />
        </dd>
      </dl>
  );
  const quotes = view.quotes.length > 0 && (
    <div role="group" aria-labelledby={quotesId}>
      <h3 id={quotesId} className="text-[12px] font-medium" style={MUTED}>Quotes from the lead ({view.quotes.length})</h3>
      <ul className="mt-1 flex flex-col gap-1.5" data-testid={`org-decisions-proposed-quotes-${rowKey}`}>
        {view.quotes.map((q, i) => (
          <li key={i} className="rounded-[6px] border-l-2 border-[var(--color-border,#e0dbd4)] pl-2" data-testid={`org-decisions-proposed-quote-${rowKey}-${i}`}>
            <blockquote className="m-0 whitespace-pre-wrap break-words text-[12px]">{q.text}</blockquote>
            <div className="text-[12px]" style={MUTED}>
              {compactLearning && JSON.stringify(q.source) === JSON.stringify(view.source)
                ? <span data-testid={`org-decisions-proposed-quote-source-${rowKey}-${i}`}>Source: proposal evidence above</span>
                : <>Source{q.inherited ? " (entry evidence)" : ""}: <SourceLabel source={q.source} testId={`org-decisions-proposed-quote-source-${rowKey}-${i}`} /></>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className={`mt-2 flex min-w-0 flex-col gap-3`} data-testid={`org-decisions-proposed-detail-${rowKey}`}>
      {title&&<h3 className="decision-learning-title" data-testid={title===label?.rule?`org-decisions-proposed-learning-${rowKey}-rule`:undefined}>{title}</h3>}
      {review ? (
        <div className="grid min-w-0 gap-1" data-testid="org-plugin-review">
          <p className="m-0 text-[12px] font-semibold">Plugin review request</p>
          {review.title !== null ? (
            <>
              <p className="decision-proposal-text m-0 whitespace-pre-wrap break-words">{review.title}</p>
              <p className="org-meta">Recording this request adds it to the decisions log. The skill, plugin and learnings stay unchanged. Implementation requires separate approval.</p>
            </>
          ) : <p role="alert" className="org-meta">This review request is missing valid review text or an observation quote.</p>}
        </div>
      ) : lineSlot ?? (view.fenced ? (view.proposedLine === "" ? null : learning ? (
        title&&label?.rule===title&&compactLearning?null:<LearningLabelView ruleFirst plainRule={compactLearning} showRule={!title || title!==label?.rule} compactMeta={compactLearning} hideMeta={compactLearning || profileReview} line={view.proposedLine ?? ""} testId={`org-decisions-proposed-learning-${rowKey}`} />
      ) : (
        <p className="decision-proposal-text whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid={`org-decisions-proposed-line-${rowKey}`}>
          {view.proposedLine}
        </p>
      )) : (
        <div className="text-[12px] leading-relaxed">
          <DocumentMarkdown text={entry.body} />
        </div>
      ))}
      {title&&entry.presentation?.why&&<p className="org-meta [overflow-wrap:anywhere]"><strong>Why</strong> {entry.presentation.why}</p>}
      {destinationSlot}
      <div className={profileReview || compactLearning ? "studio-secondary-details" : undefined}>
      <details className="min-w-0">
        <summary data-testid={`org-decisions-proposed-evidence-toggle-${rowKey}`}
          className="org-meta min-h-11 cursor-pointer content-center [overflow-wrap:anywhere]">
          {profileReview ? "Source and details" : <><span className="sr-only">Evidence details: </span>
          <span data-testid={`org-learning-source-${rowKey}`}><LearningSourceSummary source={view.source} /></span>
          {view.quotes.length > 0 ? ` · ${view.quotes.length} ${view.quotes.length === 1 ? "quote" : "quotes"}` : ""}</>}
        </summary>
        <div className="mt-2 grid gap-2 [overflow-wrap:anywhere]">
          {profileReview && <p className="org-meta" data-testid={`org-learning-source-${rowKey}`}><LearningSourceSummary source={view.source} /></p>}
          {provenance}
          {showOriginal && view.source.kind === "known" && (
            <OriginalObservationView key={blockDigest(entry.block)} entry={entry} quote={view.evidenceQuote} />
          )}
          {record !== null && view.evidenceQuote !== null && (
            <OperatorWordsEvidence rowKey={rowKey} form={record.form} pointer={record.pointer} quote={view.evidenceQuote} />
          )}
          {quotes}
        </div>
      </details>
      {secondaryAction}
      </div>
    </div>
  );
}
