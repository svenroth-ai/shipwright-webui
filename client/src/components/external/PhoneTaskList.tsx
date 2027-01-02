/*
 * PhoneTaskList — the list view on a phone (FR-01.38): one white card of rows
 * per board column. A row is status icon, title over "project · state · time",
 * the card's own Launch / Resume button and its ⋯ menu. Styles: board.css.
 */
import type { AssistantChatWork } from "../../lib/assistantChatApi";
import { AssistantAssignmentCard, assignmentColumn } from "./AssistantAssignmentCard";
import { useNavigate } from "react-router-dom";

import { useProjects } from "../../hooks/useProjects";
import { BOARD_COLUMNS, type BoardColumn } from "../../lib/boardColumnApi";
import type { ExternalTask } from "../../lib/externalApi";
import { taskLastModifiedMs } from "../../lib/taskSort";
import { groupByColumn } from "./boardGrouping";
import { orderPhoneList, type PhoneListSort } from "./phoneListSort";
import { iconClass, StatePill, stateIcon } from "./taskCardState";
import { isReadOnlyTask, isSwChangeCard, opensTaskPage, swUnavailable } from "../../lib/swBoard";
import { SwCardMenu } from "./SwCardMenu";
import { useSwPending } from "../../hooks/useSwCardActions";
import { useTaskActions } from "./useTaskActions";
import { TaskCardPhaseBadge } from "./TaskCardPhaseBadge";
import { TaskStateBadge } from "./TaskStateBadge";

function ago(ms: number): string {
  const delta = Date.now() - ms;
  if (delta < 60_000) return "just now";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  return `${Math.floor(delta / 86_400_000)}d ago`;
}

function PhoneListRow({ task, project }: { task: ExternalTask; project: string }) {
  const navigate = useNavigate();
  const { menu, primary, dialogs } = useTaskActions(task);
  const readOnly = isReadOnlyTask(task);
  const swPending = useSwPending(task.taskId);
  // A card without a task page holds no control that opens nothing.
  const opens = opensTaskPage(task);
  const OpenArea = opens ? "button" : "span";
  const Icon = stateIcon(task.state);
  const stamp = taskLastModifiedMs(task);
  const open = () => {
    if (opens) navigate(`/tasks/${task.taskId}`);
  };

  return (
    <li>
      {/* The row takes a tap and the list keys; the one button inside it that opens
          the task sits beside Launch and the menu, never around them. */}
      <div
        tabIndex={opens ? -1 : undefined}
        className={"phone-list-row" + (swPending ? " opacity-60" : "")}
        aria-busy={swPending ? true : undefined}
        onClick={open}
        onKeyDown={(ev) => {
          // Enter on the row itself (list keys); the buttons handle their own.
          if (ev.target !== ev.currentTarget || (ev.key !== "Enter" && ev.key !== " ")) return;
          ev.preventDefault();
          open();
        }}
        data-testid={`task-list-row-${task.taskId}`}
        data-task-state={task.state}
        data-nav-item={opens ? true : undefined}
      >
        <OpenArea type={opens ? "button" : undefined} className="phone-list-open no-touch-halo" data-testid={`task-list-open-${task.taskId}`}>
          <Icon className={iconClass(task.state)} size={20} aria-hidden="true" />
          <span className="phone-list-main">
            <span className="phone-list-title" data-testid={`task-list-title-${task.taskId}`}>{task.title}</span>
            <span className="phone-list-meta">
              <span className="phone-list-project">{project}</span>
              <span className="inline-flex"><StatePill state={task.state} /></span>
              {task.taskStateId && (
                <span className="inline-flex"><TaskStateBadge taskStateId={task.taskStateId} taskId={task.taskId} /></span>
              )}
              <TaskCardPhaseBadge task={task} testId={`task-list-phase-${task.taskId}`} />
              {stamp ? <span>{ago(stamp)}</span> : null}
            </span>
            {swUnavailable(task) && (
              <span className="phone-list-meta" data-testid={`task-list-sw-unread-${task.taskId}`}>
                <span className="whitespace-normal break-words">Shipwright 2.0 status could not be read: {swUnavailable(task)}</span>
              </span>
            )}
          </span>
        </OpenArea>
        {primary && !readOnly && (
          <span
            className="task-card-actions"
            data-testid={`task-list-launch-${task.taskId}`}
            data-nav-action="l"
            onClick={(ev) => ev.stopPropagation()}
          >
            {primary}
          </span>
        )}
        {(!readOnly || isSwChangeCard(task)) && (
          <span className="phone-list-menu" onClick={(ev) => ev.stopPropagation()}>
            {readOnly ? <SwCardMenu task={task} /> : menu}
          </span>
        )}
      </div>
      {dialogs}
    </li>
  );
}

export function PhoneTaskList({ tasks, labels, sort, assignments = [] }: {
  tasks: ExternalTask[];
  assignments?: AssistantChatWork[];
  labels: Record<BoardColumn, string>;
  sort: PhoneListSort;
}) {
  const { data: projects = [] } = useProjects();
  const columns = groupByColumn(tasks);
  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? id;

  return (
    <div className="phone-list density-surface" data-testid="task-list-view">
      {BOARD_COLUMNS.filter((c) => columns[c].length > 0 || assignments.some(work=>assignmentColumn(work)===c)).map((c) => (
        <section key={c} aria-label={labels[c]}>
          <h2 className="phone-list-head">
            {labels[c]} {columns[c].length + assignments.filter(work=>assignmentColumn(work)===c).length}
          </h2>
          <ul className="phone-list-card">
            {assignments.filter(work=>assignmentColumn(work)===c).map(work=><li key={work.id}><AssistantAssignmentCard work={work}/></li>)}
            {orderPhoneList(columns[c], sort).map((t) => (
              <PhoneListRow key={t.taskId} task={t} project={name(t.projectId)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
