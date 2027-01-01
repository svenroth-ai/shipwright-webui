/*
 * Single TaskBoard card.
 *
 * Phase B1 rebuild (iterate 3.7b — 2026-04-20) against
 * `webui/designs/screens/kanban-with-projects.html` lines 546–730.
 *
 * Shape:
 *   ┌─────────────────────────────────────────────┐
 *   │ Title                       │ ▸ kind-stripe │   ← pipeline/iterate only
 *   │ 🏷 build-tag   15/15 ✓                      │
 *   │ abc1234 (mono)                      5h ago  │
 *   └─────────────────────────────────────────────┘
 *
 * Per-column card variants:
 *   - Draft  → Launch button only (can't resume a never-launched task).
 *   - In-progress → Launch + Resume always-visible (brown solid).
 *   - Done → neither launch nor resume (done-check indicator only).
 *
 * Sizing locks (explicit, not token) per B1 spec:
 *   padding:       12px 14px
 *   border-radius: 10px
 *
 * `testCounts` and `phase` fields don't exist on ExternalTask yet
 * (ADR-045 — deferred). Rendering is gracefully skipped when absent.
 *
 * Iterate 3 remediation v2 — Surface 1 (2026-04-21):
 *   - Whole-card click target now navigates to TaskDetail. The title text
 *     is no longer its own <button>; title editing lives in the Rename menu
 *     item (ADR-035). Keyboard support via Enter / Space on the role=button
 *     wrapper + inner controls (menu, launch pill, start pill) suppress
 *     their click propagation so they don't double-fire the navigate.
 *
 * Iterate 3.7d-b1 / 3.7e-b1 (2026-04-22) — always-visible `size="xs"` solid
 * action buttons (no hover-gate); footer = timestamp LEFT, actions RIGHT
 * (flex-wrap); `…` menu always visible; commit marker inline-left. CTA matrix
 * (also documented at the render site): Backlog/never-launched → Launch
 * only; In Progress (active/idle) + backlogged-already-run → Resume only;
 * Done → none. 3 px project-color left strip from `getProjectColor`
 * (synthesized projects get a hash-derived color).
 *
 * Preserved testids:
 *   task-card-<id>, task-card-open-<id>, task-card-state-<id>,
 *   task-card-time-<id>, task-card-menu-<id>, task-card-close-<id>,
 *   task-card-delete-<id>.
 * New testids (iterate 3.7d-b1):
 *   task-card-actions-<id>, task-card-launch-<id>, task-card-resume-<id>,
 *   terminal-launch-solid-launch, terminal-launch-solid-resume
 *   (the last two are the TerminalLaunchButton's own testids in `solid`
 *   variant — not card-scoped but stable per button instance).
 * Iterate 3.7e-b1:
 *   task-card-project-strip-<id>.
 */

import type { HTMLAttributes, Ref } from "react";
import { Link, useNavigate } from "react-router-dom";

import type { ExternalTask } from "../../lib/externalApi";
import { isReadOnlyTask, isSwChangeCard, opensTaskPage, readOnlyNote } from "../../lib/swBoard";
import { SwUnreadLine } from "./SwUnreadLine";
import { resolveLaunchFailure, watchedJsonlPath } from "../../lib/launchFailure";
import { LaunchFailureNotice } from "./LaunchFailureNotice";
import { StatePill, stateIcon, iconClass } from "./taskCardState";
import { workSessionRunning } from "../../lib/workSession";
import { useTaskActions } from "./useTaskActions";
import { SwCardMenu } from "./SwCardMenu";
import { useSwPending } from "../../hooks/useSwCardActions";
import { useProjects } from "../../hooks/useProjects";
import { getProjectColor } from "../../lib/projectColor";
import { taskLastModifiedMs } from "../../lib/taskSort";
import { TaskCardLeadExpander } from "./TaskCardLeadExpander";
import { ProjectPill } from "./TaskCardProjectPill";
import { TaskCardAssistantPill } from "./TaskCardAssistantPill";
import { TaskCardPhaseBadge } from "./TaskCardPhaseBadge";
import { TaskCardTags } from "./TaskCardTags";
import { TaskStateBadge } from "./TaskStateBadge";

interface Props {
  task: ExternalTask;
  /** The board's keyboard-drag hooks, spread on the title link: the link is the card's ONE Tab stop. */
  dragHandle?: HTMLAttributes<HTMLAnchorElement> & { ref?: Ref<HTMLAnchorElement> };
}

export function TaskCard({ task, dragHandle }: Props) {
  const navigate = useNavigate();
  const workRunning = workSessionRunning(task);
  const { menu, primary, dialogs } = useTaskActions(task);
  const { data: projects = [] } = useProjects();
  const swPending = useSwPending(task.taskId);

  const Icon = stateIcon(task.state);
  const stamp = lastActivity(task);
  const cwdBase = basename(task.cwd);
  // Iterate 3.7e-b1 (plan S1.2): Backlog cards are draft OR
  // awaiting_external_start — both live in the "column-draft" bucket
  // visually. Launch is the only primary action for that set; Resume
  // only makes sense once a task has actually been launched.
  // iterate 3.7f (Sven UAT 2026-04-22): only `draft` gets the Launch
  // button. `awaiting_external_start` + `active` previously got a brown
  // Terminal button — REMOVED in v0.8.6 AC-4. The card body itself is
  // the click target for opening the task detail page (which lands on
  // the Terminal tab when that's the persisted preference); a
  // dedicated Terminal CTA was redundant with that click affordance.
  // `idle` keeps the brown Resume button (Claude process ended;
  // explicit resume needed).
  const isBacklog = task.state === "draft";
  const isDone = task.state === "done";
  // Iterate 3.7e-b1 (plan S1.6): deterministic color derived from
  // project.settings.color (if set) or hashed projectId (fallback).
  const project = projects.find((p) => p.id === task.projectId);
  const projectColor = getProjectColor(
    task.projectId,
    project?.settings?.color,
  );
  // ADR-105: human-readable project label for the meta-row pill. Falls
  // back to the raw projectId while the projects query is still in flight
  // (or for an orphan task whose project row no longer exists).
  const projectName = project?.name ?? task.projectId;

  // Commit hash — lifted off the sessionUuid for now (no per-task commit
  // field in the server model). Showing the first 7 chars of the session
  // UUID gives a stable mono-font marker that looks like a commit hash
  // per mockup without inventing new data.
  const commitMarker = task.sessionUuid.slice(0, 7);

  // A read-only card (Shipwright 2.0) has no buttons; only a change has a task page and its own menu.
  const readOnly = isReadOnlyTask(task);
  const opens = opensTaskPage(task);
  const navigateToDetail = () => {
    if (opens) navigate(`/tasks/${task.taskId}`);
  };

  return (
    <>
      <div
        // A stretched link (FR-01.38): the title below is the link and its ::after covers the card, so the card
        // holds buttons without being a link itself, and is ONE keyboard stop. This handler only serves a click that
        // reaches the card without the link (a synthetic one); a real click on the link is already handled.
        onClick={(ev) => {
          if (!ev.defaultPrevented && !(ev.target as Element).closest("a[href]")) navigateToDetail(); // a modified click on the link is the browser's
        }}
        className={
          "task-card group relative shrink-0 overflow-hidden bg-[var(--color-surface)] " +
          (opens ? "cursor-pointer " : "") +
          (swPending ? "opacity-60 " : "") +
          // iterate 3.7g (Sven UAT): "Cards ein bisschen weiter auseinander
          // horizontal" — bump horizontal padding 17/14 → 20/18 (+3/+4) for
          // more breathing room; vertical stays 12.
          "pl-[20px] pr-[18px] py-[12px] transition " +
          "shadow-[0_1px_3px_rgba(0,0,0,0.06)] " +
          (!opens ? "" : "hover:-translate-y-[1px] hover:shadow-[0_4px_16px_rgba(0,0,0,0.12)]")
        }
        style={{ borderRadius: "10px" }}
        data-testid={`task-card-${task.taskId}`}
        data-density-row
        aria-busy={swPending ? true : undefined}
        data-task-state={task.state}
        data-project-id={task.projectId}
        title={readOnly ? readOnlyNote(task) : `UUID ${task.sessionUuid.slice(0, 8)} · cwd ${cwdBase}`}
      >
        {/* Project-color left-edge strip (iterate 3.7e-b1 / plan S1.6).
            3 px wide, full card height, deterministic color from
            `getProjectColor(projectId, project.settings.color)`. Absolute-
            positioned inside the `overflow-hidden` card so it hugs the
            rounded corners without clipping the content padding. */}
        <span
          aria-hidden="true"
          data-testid={`task-card-project-strip-${task.taskId}`}
          data-project-color={projectColor.hsl}
          className="pointer-events-none absolute left-0 top-0 h-full w-[3px]"
          style={{ background: projectColor.hslStripe }}
        />

        {/* Kind stripe (4×18px top-right) — no `kind` field on the model
            yet, so this renders only when a future field appears. Left
            intentionally absent for now to avoid inventing data. */}

        {/* Top row: title + menu.
            The title keeps a testid (`task-card-open-*`) for existing
            specs, but is no longer a click-target — the whole card
            navigates to TaskDetail (iterate 3.7c-1). */}
        <div className="mb-2 flex items-start gap-2">
          <div
            className="min-w-0 flex-1"
            data-testid={`task-card-open-${task.taskId}`}
          >
            <div
              className={
                "flex items-center gap-1.5 text-[14px] font-medium leading-[1.4] " +
                (isDone
                  ? "text-[var(--color-muted)]"
                  : "text-[var(--color-text)]")
              }
            >
              <Icon className={`shrink-0 ${iconClass(task.state)}`} size={14} aria-hidden="true" />
              {/* the title IS the link (and keeps the .task-card-title class the layout rules key on) */}
              {!opens ? (
                <span className="task-card-title line-clamp-2" data-testid={`task-card-link-${task.taskId}`}>
                  {task.title}
                </span>
              ) : (
                <Link
                  to={`/tasks/${task.taskId}`}
                  {...dragHandle}
                  data-nav-item
                  data-testid={`task-card-link-${task.taskId}`}
                  title={task.title}
                  className="task-card-title task-card-link no-touch-halo line-clamp-2"
                >
                  {task.title}
                </Link>
              )}
            </div>
          </div>

          {(!readOnly || isSwChangeCard(task)) && (
            <div className="flex shrink-0 items-center gap-0.5">{readOnly ? <SwCardMenu task={task} /> : menu}</div>
          )}
        </div>

        {/* Meta row — project pill + state pill + phase badge. Phase: prefer server task.phase
            (ADR-056); legacy tasks fall back to title-keyword derivation. */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          data-testid={`task-card-meta-${task.taskId}`}
        >
          {/* Project pill (ADR-105) — leftmost element, left of the
              StatePill. The faint 3 px left-edge strip washed out on a
              multi-project board; this names the project explicitly and
              anchors it with a solid accent-color dot. */}
          <ProjectPill
            taskId={task.taskId}
            projectId={task.projectId}
            name={projectName}
            color={projectColor}
          />
          <StatePill state={task.state} />
          {/* User-owned TASK state (GitHub #660) — distinct from the session-state pill. */}
          <TaskStateBadge taskStateId={task.taskStateId} taskId={task.taskId} />
          {/* Whose session (AS-3): the assistant's purple pill; none = yours. */}
          <TaskCardAssistantPill task={task} />
          <TaskCardPhaseBadge task={task} />
        </div>

        <SwUnreadLine task={task} />

        {/* Lead metadata expander (FR-04.11) — in-place, ChevronRight/Down
            toggle + panel; stopPropagation on the whole block (both the
            toggle and the open panel) so it never reaches the card's own
            onClick={navigateToDetail} above. Renders nothing when the task
            has no lead tag and no domain/priority/complexityHint set. */}
        <TaskCardTags task={task} />
        <TaskCardLeadExpander task={task} />

        {/* Launch failure notice (FR-01.61, A17) — a launch_failed / jsonl_missing
            card is no longer silent: the SAME words as the task-detail header +
            campaign card, with recovery. Not a toast (it persists). */}
        {!workRunning && (task.state === "launch_failed" || task.state === "jsonl_missing") && (
          <div className="mt-2 task-card-raised" onClick={(e) => e.stopPropagation()}>
            <LaunchFailureNotice
              testId={`task-card-failure-${task.taskId}`}
              failure={resolveLaunchFailure({ source: "task", state: task.state })!}
              path={watchedJsonlPath(task.sessionUuid)}
              actions={{
                "open-terminal": { onClick: navigateToDetail, label: "Open" },
                resume: { onClick: navigateToDetail },
              }}
            />
          </div>
        )}

        {/* Footer: timestamp + commit marker LEFT, action buttons RIGHT.
            Layout uses flex-wrap so on narrow cards the action buttons
            stack below the timestamp instead of overflowing. Each action
            button stops click propagation so it copies the command instead
            of navigating to TaskDetail (iterate 3.7d-b1). */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-muted)]">
          <div className="flex items-center gap-2 min-w-0">
            {stamp && (
              <span
                title={stamp.full}
                data-testid={`task-card-time-${task.taskId}`}
                className="whitespace-nowrap"
              >
                {stamp.short}
              </span>
            )}
            {!isBacklog && (
              <span
                className="font-mono text-[12px] opacity-75"
                data-testid={`task-card-commit-${task.taskId}`}
              >
                {commitMarker}
              </span>
            )}
          </div>
          {!isDone && !readOnly && (
            <div
              className="task-card-actions ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2"
              data-testid={`task-card-actions-${task.taskId}`}
            >
              {primary}
            </div>
          )}
        </div>

        {/* State dataset — kept for testid parity with section-02 tests. */}
        <span
          className="sr-only"
          data-testid={`task-card-state-${task.taskId}`}
        >
          {task.state}
        </span>
      </div>

      {dialogs}
    </>
  );
}

function lastActivity(task: ExternalTask): { short: string; full: string } | null {
  // Canonical "last modified" (JSONL mtime → launchedAt → createdAt), shared
  // with the board sort + List view via lib/taskSort so the card's timestamp
  // and its sorted position always agree.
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

function basename(p: string): string {
  if (!p) return "";
  const norm = p.replace(/\\/g, "/");
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? p;
}
