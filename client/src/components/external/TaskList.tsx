/*
 * Table-backed List view for the TaskBoard.
 *
 * Iterate 3.7d-b1 (2026-04-22) rebuild:
 *   - Proper semantic <table> with <thead>/<tbody>.
 *   - Columns: Title · State · Phase · Commit · Updated · Actions.
 *   - Sortable headers:
 *       - "Title"   → alphabetical toggle (asc/desc).
 *       - "Updated" → default; last-activity desc by default, toggle on click.
 *     The other headers are static labels (non-sortable for now — no obvious
 *     meaningful sort for State / Phase / Commit beyond bucket-grouping).
 *   - Full row click → TaskDetail. Actions column + menu stops propagation.
 *   - Phase column: no phase field on ExternalTask yet (ADR-045 — deferred);
 *     renders `—` until the phase projection lands.
 *   - Commit column: short sessionUuid slice as a stand-in for a future
 *     per-task commit field; draft tasks render `—` because a never-
 *     launched task has no meaningful commit to show.
 *
 * Tokens only from index.css; no neutral-* / gray-* utilities. Same visual
 * vocabulary as TaskCard so the two views feel like the same surface in
 * different layouts.
 *
 * Testids:
 *   task-list-view, task-list-table,
 *   task-list-header-<column>, task-list-row-<taskId>,
 *   task-list-cell-<taskId>-<column>,
 *   task-list-title-<id>, task-list-menu-<id>,
 *   task-list-close-<id>, task-list-delete-<id>,
 *   task-list-launch-<id>.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Loader,
  MoreHorizontal,
  PauseCircle,
  Zap,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

import type { ExternalTask, ExternalTaskState } from "../../lib/externalApi";
import {
  compareTasksByLastModifiedDesc,
  taskLastModifiedMs,
} from "../../lib/taskSort";
import {
  useDeleteExternalTask,
} from "../../hooks/useExternalTasks";
import { getPhaseStyle, derivePhaseFromTitle } from "../../lib/phaseStyle";
import { LaunchOrOpenTerminal } from "./LaunchOrOpenTerminal";
import { taskPrimaryAction } from "./useTaskActions";
import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";
import { useDoneGuard } from "./useDoneGuard";

const NONTERMINAL_STATES: ExternalTaskState[] = [
  "active",
  "idle",
  "awaiting_external_start",
];

type SortKey = "title" | "updated";
type SortDir = "asc" | "desc";

interface Props {
  tasks: ExternalTask[];
}

export function TaskList({ tasks }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("updated");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const sorted = useMemo(() => {
    const arr = [...tasks];
    if (sortKey === "title") {
      arr.sort((a, b) =>
        (a.title ?? "").localeCompare(b.title ?? "", undefined, {
          sensitivity: "base",
        }),
      );
      if (sortDir === "desc") arr.reverse();
    } else {
      // "Updated" (the default). Desc = newest-modified first, via the SAME
      // shared comparator the board columns use — so the List default order
      // and each board column agree card-for-card (incl. the taskId tiebreak).
      // Asc just flips it for the header toggle.
      arr.sort(compareTasksByLastModifiedDesc);
      if (sortDir === "asc") arr.reverse();
    }
    return arr;
  }, [tasks, sortKey, sortDir]);

  function onHeaderClick(next: SortKey) {
    if (sortKey === next) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(next);
      setSortDir(next === "title" ? "asc" : "desc");
    }
  }

  return (
    <div
      data-testid="task-list-view"
      // iterate 3.7h (Sven UAT): drop the 1600-max inner container + outer
      // px-6 padding. Outer .page-container in TaskBoardPage now owns the
      // width + margins so the table aligns with the header + filter row.
      className="density-surface flex flex-1 flex-col"
    >
      <div
        className={
          "overflow-clip rounded-[var(--radius-card)] " +
          "border border-[var(--color-border)] bg-[var(--color-surface)]"
        }
      >
        <table
          data-testid="task-list-table"
          className="w-full border-collapse text-left text-[13px]"
        >
          <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[var(--color-muted-bg)]">
            <tr
              className={
                "border-b border-[var(--color-border)] bg-[var(--color-muted-bg)] " +
                "text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-muted)]"
              }
            >
              <SortableTh
                col="title"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              >
                Title
              </SortableTh>
              <th
                data-testid="task-list-header-state"
                className="whitespace-nowrap px-4 py-2"
              >
                State
              </th>
              <th
                data-testid="task-list-header-phase"
                className="hidden whitespace-nowrap px-4 py-2 md:table-cell"
              >
                Phase
              </th>
              <th
                data-testid="task-list-header-commit"
                className="hidden whitespace-nowrap px-4 py-2 md:table-cell"
              >
                Commit
              </th>
              <SortableTh
                col="updated"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              >
                Updated
              </SortableTh>
              <th
                data-testid="task-list-header-actions"
                className="w-px whitespace-nowrap px-4 py-2 text-right"
              >
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-[13px] text-[var(--color-muted)]"
                >
                  No tasks match the current filter.
                </td>
              </tr>
            ) : (
              sorted.map((t) => <TaskListRow key={t.taskId} task={t} />)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface SortableThProps {
  col: SortKey;
  sortKey: SortKey;
  sortDir: SortDir;
  onClick: (next: SortKey) => void;
  children: React.ReactNode;
}

function SortableTh({
  col,
  sortKey,
  sortDir,
  onClick,
  children,
}: SortableThProps) {
  const active = sortKey === col;
  return (
    <th
      data-testid={`task-list-header-${col}`}
      data-sort-active={active || undefined}
      data-sort-dir={active ? sortDir : undefined}
      className={`whitespace-nowrap px-4 py-2${col === "title" ? " w-full" : ""}`}
    >
      <button
        type="button"
        onClick={() => onClick(col)}
        className={
          "inline-flex items-center gap-1 text-[12px] font-semibold uppercase tracking-[0.04em] " +
          (active
            ? "text-[var(--color-text)]"
            : "text-[var(--color-muted)] hover:text-[var(--color-text)]")
        }
        aria-label={`Sort by ${String(children)} ${active && sortDir === "asc" ? "descending" : "ascending"}`}
      >
        <span>{children}</span>
        {active ? (
          sortDir === "asc" ? (
            <ChevronUp size={12} />
          ) : (
            <ChevronDown size={12} />
          )
        ) : (
          <ChevronDown size={12} className="opacity-40" />
        )}
      </button>
    </th>
  );
}

function TaskListRow({ task }: { task: ExternalTask }) {
  const navigate = useNavigate();
  const done = useDoneGuard();
  const primary = taskPrimaryAction(task);
  const deleteMut = useDeleteExternalTask();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const Icon = stateIcon(task.state);
  const stamp = lastActivity(task);
  const commitMarker = task.sessionUuid.slice(0, 7);
  const isDraft = task.state === "draft";
  const isDone = task.state === "done";
  const isInProgress =
    task.state === "active" ||
    task.state === "idle" ||
    task.state === "awaiting_external_start";

  const onDeleteClick = () => {
    if (NONTERMINAL_STATES.includes(task.state)) {
      setConfirmDelete(true);
    } else {
      deleteMut.mutate(task.taskId);
    }
  };

  const go = () => navigate(`/tasks/${task.taskId}`);

  return (
    <>
      <tr
        role="button"
        tabIndex={0}
        onClick={go}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            go();
          }
        }}
        className={
          "cursor-pointer border-t border-[var(--color-border)] " +
          "transition-colors hover:bg-[var(--color-muted-bg)] " +
          "focus:outline-none focus-visible:bg-[var(--color-muted-bg)]"
        }
        data-testid={`task-list-row-${task.taskId}`}
        data-task-state={task.state} data-nav-item
      >
        <td
          className="w-full max-w-0 px-4 py-3"
          data-testid={`task-list-cell-${task.taskId}-title`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Icon className={"shrink-0 " + iconClass(task.state)} size={14} />
            <span
              className={
                "sw-list-title truncate font-medium " +
                (isDone
                  ? "text-[var(--color-muted)]"
                  : "text-[var(--color-text)]")
              }
              data-testid={`task-list-title-${task.taskId}`}
            >
              {task.title}
            </span>
          </div>
        </td>
        <td
          className="whitespace-nowrap px-4 py-3"
          data-testid={`task-list-cell-${task.taskId}-state`}
        >
          <StatePill state={task.state} />
        </td>
        <td
          className="hidden whitespace-nowrap px-4 py-3 text-[12px] text-[var(--color-muted)] md:table-cell"
          data-testid={`task-list-cell-${task.taskId}-phase`}
        >
          {/* v0.4.2 — phase badge using the same source-priority chain
              as TaskCard / TaskDetailHeader: server-persisted task.phase
              first, title-keyword fallback as a last resort. Stays in
              sync with the kanban via the shared phaseStyle helpers. */}
          <PhaseCell task={task} />
        </td>
        <td
          className="hidden whitespace-nowrap px-4 py-3 font-mono text-[12px] text-[var(--color-muted)] md:table-cell"
          data-testid={`task-list-cell-${task.taskId}-commit`}
        >
          {isDraft ? "—" : commitMarker}
        </td>
        <td
          className="whitespace-nowrap px-4 py-3 text-[12px] text-[var(--color-muted)]"
          title={stamp?.full}
          data-testid={`task-list-cell-${task.taskId}-updated`}
        >
          {stamp?.short ?? "—"}
        </td>
        <td
          className="whitespace-nowrap px-4 py-3 text-right"
          data-testid={`task-list-cell-${task.taskId}-actions`}
          onClick={(ev) => ev.stopPropagation()}
          onKeyDown={(ev) => ev.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-end gap-1">
            {(isDraft || isInProgress) && (
              <span
                className="task-card-actions"
                data-testid={`task-list-launch-${task.taskId}`}
                data-nav-action="l"
              >
                {/* the card's own button; a session still starting keeps its Launch */}
                {primary ?? <LaunchOrOpenTerminal task={task} variant="solid" color="green" size="xs" />}
              </span>
            )}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  onClick={(ev) => ev.stopPropagation()}
                  className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-muted-bg)] hover:text-[var(--color-text)]"
                  aria-label="Task actions"
                  data-testid={`task-list-menu-${task.taskId}`}
                >
                  <MoreHorizontal size={14} />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={4}
                  className="z-50 min-w-[160px] rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-sm shadow-[var(--shadow-card)]"
                >
                  <DropdownMenu.Item
                    onSelect={() => done.close(task)}
                    disabled={task.state === "done"}
                    className="cursor-pointer rounded px-2 py-1 text-[var(--color-text)] outline-none data-[highlighted]:bg-[var(--color-muted-bg)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40"
                    data-testid={`task-list-close-${task.taskId}`}
                  >
                    Close (mark done)
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={onDeleteClick}
                    className="cursor-pointer rounded px-2 py-1 text-[var(--color-error)] outline-none data-[highlighted]:bg-[var(--color-error-bg)]"
                    data-testid={`task-list-delete-${task.taskId}`}
                  >
                    Delete (remove from board)
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </td>
      </tr>

      <ConfirmDeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        task={task}
        onConfirm={() => {
          deleteMut.mutate(task.taskId);
          setConfirmDelete(false);
        }}
      />
      {done.dialog}
    </>
  );
}

/**
 * v0.4.2 — phase chip for the List view. Mirrors the TaskCard phase
 * resolution exactly: persisted task.phase wins, title-keyword fallback
 * fires only when the task lacks the persisted field. Returns the em-
 * dash placeholder when neither source resolves so the column keeps a
 * stable width.
 */
function PhaseCell({ task }: { task: ExternalTask }) {
  // Plain Claude (new-plain) has no phase by design — title-keyword
  // fallback would emit bogus phases for free-form chat titles. Render
  // the em-dash placeholder so the column keeps a stable width.
  if (task.actionId === "new-plain") {
    return <span className="text-[var(--color-muted)]">—</span>;
  }
  const fallback = derivePhaseFromTitle(task.title);
  const phaseId = task.phase ?? fallback?.id ?? null;
  const phaseLabel = task.phaseLabel ?? fallback?.label ?? null;
  if (!phaseId || !phaseLabel) {
    return <span className="text-[var(--color-muted)]">—</span>;
  }
  const style = getPhaseStyle(phaseId);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ${style.cls}`}
      data-testid={`task-list-phase-${task.taskId}`}
      data-phase={phaseId}
      data-phase-source={task.phase ? "task" : "title-fallback"}
      title={`Phase: ${phaseLabel}`}
    >
      <span
        className={`inline-block h-1.5 w-1.5 rounded-full ${style.dot}`}
        aria-hidden="true"
      />
      {phaseLabel}
    </span>
  );
}

function StatePill({ state }: { state: ExternalTaskState }) {
  const tone = statePillTone(state);
  return (
    <span
      data-state={state}
      className="sw-session-state inline-flex items-center gap-1 rounded-[10px] px-2 py-[2px] text-[12px] font-semibold"
      style={{ background: tone.bg, color: tone.fg }}
    >
      <span className="sw-session-word">{state}</span>
    </span>
  );
}

function statePillTone(state: ExternalTaskState): { bg: string; fg: string } {
  switch (state) {
    case "active":
    case "awaiting_external_start":
      return { bg: "var(--color-warning-bg)", fg: "var(--color-warning-text)" };
    case "idle":
      return { bg: "var(--color-muted-bg)", fg: "var(--color-muted)" };
    case "jsonl_missing":
    case "launch_failed":
      return { bg: "var(--color-error-bg)", fg: "var(--color-error)" };
    case "done":
      return { bg: "var(--color-info-bg)", fg: "#2563eb" };
    case "draft":
    default:
      return { bg: "var(--color-muted-bg)", fg: "var(--color-muted)" };
  }
}

function stateIcon(state: ExternalTaskState) {
  switch (state) {
    case "draft":
      return Circle;
    case "awaiting_external_start":
      return Loader;
    case "active":
      return Zap;
    case "idle":
      return PauseCircle;
    case "jsonl_missing":
    case "launch_failed":
      return AlertTriangle;
    case "done":
      return CheckCircle2;
  }
}

function iconClass(state: ExternalTaskState): string {
  switch (state) {
    case "active":
      return "text-[var(--color-success)]";
    case "idle":
      return "text-[var(--color-muted)]";
    case "awaiting_external_start":
      return "text-[var(--color-warning)]";
    case "jsonl_missing":
    case "launch_failed":
      return "text-[var(--color-error)]";
    case "done":
      return "text-[var(--color-success)]";
    case "draft":
    default:
      return "text-[var(--color-muted)]";
  }
}

function lastActivity(
  task: ExternalTask,
): { short: string; full: string } | null {
  // Same canonical timestamp the sort uses (lib/taskSort) — so the "Updated"
  // column text and the row's sort position can never disagree.
  const ms = taskLastModifiedMs(task);
  if (!ms) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const ago = relative(Date.now() - ms);
  return { short: ago, full: `${ago} (${d.toISOString()})` };
}

function relative(deltaMs: number): string {
  if (deltaMs < 60_000) return "just now";
  if (deltaMs < 3_600_000) return `${Math.floor(deltaMs / 60_000)}m ago`;
  if (deltaMs < 86_400_000) return `${Math.floor(deltaMs / 3_600_000)}h ago`;
  return `${Math.floor(deltaMs / 86_400_000)}d ago`;
}
