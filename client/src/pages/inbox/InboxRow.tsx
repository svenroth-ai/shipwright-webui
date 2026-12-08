/*
 * InboxRow — one session entry (a question or a notice) as an Inbox row
 * (FR-01.38; compact rows iterate-2026-11-22-w2-inbox-triage-look). Chip and
 * first line of the text; the copyable session id and the age. Actions: answer
 * in the terminal and open the task. The full text lives in the details the row
 * opens. The frame (hover zone, three dots, swipe) is the shared RowCard.
 */
import { ExternalLink, Terminal } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { TriageIdCopy } from "../../components/triage/TriageIdCopy";
import type { RowAction } from "../../components/common/RowMoreMenu";
import { formatRelativeTime } from "../../lib/formatTime";
import type { ExternalTask } from "../../lib/externalApi";
import { buildTaskTerminalDeepLink } from "../../lib/taskDeepLink";
import { InboxResumeButton } from "./InboxResumeButton";
import { RowCard } from "../../components/common/RowCard";
import type { InboxRowModel } from "./inboxRowModel";

interface Props {
  itemKey: string;
  /** The DOM id of the row's title (the question): a watcher's proposal paired under the row points at it with aria-describedby. */
  rowId?: string;
  sessionUuid: string;
  model: InboxRowModel;
  task: ExternalTask | undefined;
  selected?: boolean;
  onOpen: () => void;
}

export function InboxRow({ itemKey, rowId, sessionUuid, model, task, selected = false, onOpen }: Props) {
  const navigate = useNavigate();
  const timeAgo = useMemo<string | null>(() => {
    const stamp = task?.launchedAt ?? task?.createdAt;
    return stamp ? formatRelativeTime(stamp) : null;
  }, [task?.launchedAt, task?.createdAt]);

  const actions: RowAction[] = [];
  if (task && model.answeredInTerminal) {
    actions.push({ id: "answer", label: "Answer in the terminal", icon: <Terminal size={18} />, tone: "strong", onSelect: () => navigate(buildTaskTerminalDeepLink(task.taskId)) });
  }
  if (task) {
    actions.push({ id: "open-task", label: "Open task", icon: <ExternalLink size={18} />, onSelect: () => navigate(`/tasks/${task.taskId}`) });
  }

  return (
    <RowCard
      idPrefix="inbox-row"
      className="inbox-row"
      rowKey={itemKey}
      testId={`inbox-card-${itemKey}`}
      selected={selected}
      onOpen={onOpen}
      menuLabel={`Actions for ${model.title}`}
      actions={actions}
      leading={actions.slice(0, 1).map((a) => a.id)}
      zone={
        task && model.answeredInTerminal ? (
          <InboxResumeButton task={task} idKey={itemKey} />
        ) : (
          task && (
            <button type="button" className="inbox-row-btn is-primary" onClick={() => navigate(`/tasks/${task.taskId}`)} data-testid={`inbox-row-open-${itemKey}`}>
              Open task
            </button>
          )
        )
      }
      main={
        <div className="rowc-head">
          <span className={`inbox-chip is-${model.chip.tone}`} data-testid={`inbox-chip-${itemKey}`}>
            {model.chip.label}
          </span>
          <h3 id={rowId} className="rowc-title">
            <button type="button" onClick={onOpen} data-nav-item data-testid={`inbox-row-title-${itemKey}`} className="inbox-row-title">
              <span className="inbox-row-clamp">{model.title}</span>
            </button>
          </h3>
        </div>
      }
      meta={
        <>
          <TriageIdCopy
            id={sessionUuid}
            display={sessionUuid.slice(0, 8)}
            testIdBase={`inbox-row-${itemKey}`}
            title={`Session ${sessionUuid}`}
            label="Copy session id"
          />
          {timeAgo && (
            <span className="rowc-age" data-testid={`inbox-row-age-${itemKey}`}>
              {timeAgo}
            </span>
          )}
        </>
      }
    />
  );
}
