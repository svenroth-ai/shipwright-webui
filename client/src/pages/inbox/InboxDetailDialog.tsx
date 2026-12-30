/*
 * InboxDetailDialog — the details an Inbox row opens
 * (iterate-2026-11-22-w2-inbox-triage-look; side panel or bottom sheet,
 * FR-01.38). The row only shows the first line, so everything the operator needs
 * to decide lives here: the question (markdown only for the kinds that always
 * rendered it, through the XSS-safe MarkdownText; picker prompts in a mono box),
 * the option chips of an AskUserQuestion, the honesty line, "Answer in the
 * terminal" and "Open task". A lead question and a Shipwright 2.0 question carry
 * their answer controls.
 *
 * Mounted by InboxCard as a SIBLING of the row: a portal bubbles React events up
 * the React tree, and the row's click would reopen it.
 */
import { ExternalLink } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { DetailFrame } from "../../components/common/DetailFrame";
import { InertContentContext } from "../../components/external/inertContent";
import { MarkdownText } from "../../components/external/MarkdownText";
import type { ExternalTask, InboxItem } from "../../lib/externalApi";
import { formatRelativeTime } from "../../lib/formatTime";
import type { LeadQuestionInboxItem } from "../../lib/leadQuestionApi";
import { capitalised, DetailFact, DetailHero, type DetailIcon } from "../../components/common/DetailParts";
import { LeadAnswerPanel } from "./InboxCard.LeadQuestion";
import { InboxResumeButton } from "./InboxResumeButton";
import { InboxTerminalHonesty } from "./InboxHonesty";
import { SwActionPanel } from "./SwActionPanel";
import type { InboxRowModel } from "./inboxRowModel";
import type { AskDismiss } from "./useAskDismiss";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: InboxItem;
  itemKey: string;
  model: InboxRowModel;
  task: ExternalTask | undefined;
  projectName?: string;
  askDismiss?: AskDismiss | null;
}

export function InboxDetailDialog({ open, onOpenChange, item, itemKey, model, task, projectName, askDismiss = null }: Props) {
  const navigate = useNavigate();
  const contextLine = task?.title ?? item.taskTitle;
  const title = model.title || model.chip.label;
  const icon: DetailIcon = item.kind === "lead_question" ? "lead" : model.filter === "notices" ? "notice" : "ask";
  // The same stamp as the row's age.
  const received = task?.launchedAt ?? task?.createdAt;
  if (!open) return null;

  return (
    <DetailFrame
      heading={capitalised(model.chip.label)}
      name={title}
      onClose={() => onOpenChange(false)}
      returnFocus={`inbox-row-title-${itemKey}`}
      testId={`inbox-detail-${itemKey}`}
    >
      <DetailHero icon={icon} chip={<span className={`inbox-dchip is-${model.chip.tone}`}>{model.chip.label}</span>} title={title} />

      <div className="detail-section">
        <div className="detail-label">{model.textLabel}</div>
        <div className="detail-text" data-testid={`inbox-question-text-${itemKey}`}>
          <InertContentContext.Provider value={item.kind === "sw_question"}>
          {model.asks.length > 0 ? (
            model.asks.map((ask, pi) => (
              <div key={pi} className={pi > 0 ? "detail-ask-next" : undefined}>
                {ask.header && <div className="detail-label">{ask.header}</div>}
                <div className="whitespace-pre-wrap">{ask.question}</div>
                {ask.context && <div className="detail-muted">{ask.context}</div>}
                {ask.options && ask.options.length > 0 && (
                  <div className="detail-options">
                    {ask.options.map((o, i) => (
                      <span key={i} data-testid={pi === 0 ? `inbox-option-chip-${i}` : `inbox-option-chip-${pi}-${i}`} className="detail-option">
                        {o}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : model.format === "markdown" ? (
            <MarkdownText text={model.text} />
          ) : model.format === "mono" ? (
            <pre className="detail-mono">{model.text}</pre>
          ) : (
            <div className="whitespace-pre-wrap">{model.text}</div>
          )}
          </InertContentContext.Provider>
        </div>
      </div>

      {model.answeredInTerminal && <InboxTerminalHonesty itemKey={itemKey} />}

      <dl className="detail-facts">
        {projectName && <DetailFact label="Project">{projectName}</DetailFact>}
        <DetailFact label={model.refId ? "Reference" : "Task"} testId={`inbox-task-context-pill-${itemKey}`}>
          {contextLine}
        </DetailFact>
        {!model.refId && (
          <DetailFact label="Session">
            <code title={`Session ${item.sessionUuid}`}>{item.sessionUuid.slice(0, 8)}</code>
          </DetailFact>
        )}
        {received && (
          <DetailFact label="Received">
            <time dateTime={received} title={new Date(received).toLocaleString()}>
              {formatRelativeTime(received)}
            </time>
          </DetailFact>
        )}
      </dl>

      {item.kind === "lead_question" && <LeadAnswerPanel item={item as LeadQuestionInboxItem} itemKey={itemKey} />}
      {item.kind === "sw_question" && <SwActionPanel item={item} itemKey={itemKey} />}

      {task && (
        <div className="detail-foot detail-foot--stack">
          {model.answeredInTerminal && <InboxResumeButton task={task} idKey={`${itemKey}-dialog`} variant="dialog" />}
          <button
            type="button"
            className="ax-btn2"
            data-testid={`inbox-open-task-${itemKey}`}
            onClick={() => {
              onOpenChange(false);
              navigate(`/tasks/${task.taskId}`, item.kind === "lead_question" ? undefined : { state: { focusTerminal: true } });
            }}
          >
            <ExternalLink size={14} aria-hidden="true" />
            Open task
          </button>
          {askDismiss && (
            <button
              type="button"
              className="ax-btn2"
              data-testid={`inbox-dismiss-${itemKey}`}
              disabled={askDismiss.dismissing}
              onClick={() => void askDismiss.dismiss().then((done) => done && onOpenChange(false))}
            >
              Dismiss
            </button>
          )}
          {askDismiss?.failed && (
            <p role="alert" className="detail-muted" data-testid={`inbox-dismiss-error-${itemKey}`}>
              Could not dismiss this question. Try again.
            </p>
          )}
        </div>
      )}
    </DetailFrame>
  );
}
