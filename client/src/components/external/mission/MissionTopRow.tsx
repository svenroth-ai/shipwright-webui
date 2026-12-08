/*
 * MissionTopRow — the `.mc-top` top row of Mission Control (A13, FR-01.57).
 *
 * A RESTYLE of the header, not a rewrite: every behaviour of the former
 * TaskDetailHeader is preserved verbatim (TaskDetailHeader now delegates here).
 * Deltas: (1) the breadcrumb — "Board › <Project>" with BOTH segments clickable
 * (Board → `/`, project → the projects surface until A16); (2) an ADDITIVE
 * "Awaiting approval" design-gate pill (from `useMissionState`, kept alongside the
 * rich task-state badge — lossless). Everything else is unchanged: title + rename,
 * Instruments, the Resume CTA (hidden when done), the full `⋯` HeaderMenu.
 *
 * Guards: NO chat composer (DO-NOT #3); Resume auto-executes (DO-NOT #5).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useProjects } from "../../../hooks/useProjects";
import { useDeleteExternalTask } from "../../../hooks/useExternalTasks";
import { hasLaunchedBefore } from "../../../lib/taskLifecycle";
import { useIsCompactViewport } from "../../../hooks/useIsCompactViewport";
import { useWidthClass } from "../../../hooks/useWidthClass";
import { useMissionState } from "../../../hooks/useMissionState";
import { type EditableTaskTitleHandle } from "../EditableTaskTitle";
import { ProjectChipMenu } from "../ProjectChipMenu";
import { ConfirmDeleteDialog } from "../ConfirmDeleteDialog";
import { SessionMetadata } from "../SessionMetadata";
import { EditTaskModal } from "../EditTaskModal";
import { TaskDescriptionDisclosure } from "../TaskDescriptionDisclosure";
import { StateBadge, STATE_BADGE_KEYFRAMES } from "../TaskDetailHeader/StateBadge";
import { LaunchCTA } from "../TaskDetailHeader/LaunchCTA";
import { ResumeCTA } from "../TaskDetailHeader/ResumeCTA";
import { LaunchFailureRecovery } from "../TaskDetailHeader/LaunchFailureRecovery";
import { TitleEdit } from "../TaskDetailHeader/TitleEdit";
import { HeaderMenu } from "../TaskDetailHeader/HeaderMenu";
import { useTerminalExpanded } from "../../../hooks/useTerminalExpanded";
import { Instruments } from "./Instruments";
import { MissionMetaLine } from "./MissionMetaLine";
import { workSessionRunning } from "../../../lib/workSession";
import { OpenTerminalButton } from "../OpenTerminalButton";

type CtaMode = "launch" | "resume" | "terminal" | "none";

// FR-01.01 AC-6: a draft task that's already run must Resume, not Launch —
// `claude --session-id` against an already-used session is rejected.
function ctaFor(task: Pick<ExternalTask, "state" | "firstJsonlObservedAt" | "assistantWorkSession">): CtaMode {
  if (workSessionRunning(task)) return "terminal";
  if (task.state === "draft") return hasLaunchedBefore(task) ? "resume" : "launch";
  if (task.state === "idle" || task.state === "active") return "resume";
  return "none";
}

interface Props {
  task: ExternalTask;
  /** Model label from TaskDetailPage's single transcript poller (campaign D15). */
  modelName?: string | null;
}

export function MissionTopRow({ task, modelName }: Props) {
  const projectsQ = useProjects();
  const deleteMut = useDeleteExternalTask();
  const navigate = useNavigate();
  // Compact (≤1023px = tablet + phone, iterate-2026-09-06-tablet-ipad-ux-pass):
  // the breadcrumb + meta sub-line drop for terminal headroom. Was phone-only
  // (≤767px) — on an iPad the full desktop row (breadcrumb + title + badge +
  // gate pill + project menu + Instruments + CTA + menu, all fighting for one
  // line) wrapped across several lines and ate most of the visible header
  // height before the terminal even started (Sven, 2026-09-06).
  const isCompact = useIsCompactViewport();
  // Phone: "Expand terminal" lives beside the task tabs (PhoneTaskTabs).
  const isPhone = useWidthClass() === "compact";
  // The cluster's shared mission-state derivation (A11) — drives the additive
  // design-gate pill; never re-derived (DO-NOT #16, no JSONL-mtime staleness).
  const missionState = useMissionState(task);
  // Compact "expand terminal": hides the page chrome below this bar via a
  // <html> flag (styles/keyboard-fit.css); the toggle lives HERE, in the header,
  // never over the terminal where it would cover status messages.
  const [expanded, toggleExpanded] = useTerminalExpanded();

  const [ctaError, setCtaError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const titleRef = useRef<EditableTaskTitleHandle | null>(null);

  const cta = ctaFor(task);
  const isLaunchFailure = task.state === "launch_failed" || task.state === "jsonl_missing";

  // Clear stale ctaError on CTA-mode flip (guarded so initial mount is a no-op).
  useEffect(() => {
    setCtaError((prev) => (prev === null ? prev : null));
  }, [task.state]);

  const projectName = useMemo(() => {
    const list = projectsQ.data ?? [];
    const found = list.find((p) => p.id === task.projectId);
    if (found) return found.name;
    if (task.projectId === "unassigned") return "Unassigned";
    return task.projectId;
  }, [projectsQ.data, task.projectId]);

  const startedAt = task.launchedAt ?? task.firstJsonlObservedAt ?? task.createdAt;
  const lastEventAt = task.lastJsonlSeenMtimeMs
    ? new Date(task.lastJsonlSeenMtimeMs).toISOString()
    : undefined;

  const handleRename = useCallback(() => titleRef.current?.startEdit(), []);

  const handleDeleteClick = useCallback(() => {
    const immediate =
      task.state === "done" ||
      task.state === "draft" ||
      task.state === "launch_failed" ||
      task.state === "jsonl_missing";
    if (immediate) {
      deleteMut.mutate(task.taskId, { onSuccess: () => navigate("/") });
    } else {
      setConfirmDeleteOpen(true);
    }
  }, [deleteMut, navigate, task.state, task.taskId]);

  // Shared between the phone and desktop branches below — identical instruments
  // + CTA + menu cluster, only the wrapping row differs (iterate-2026-08-13:
  // phone gets its own row split to fix the back-arrow/actions vertical-centering
  // overlap against the two-line title+status block — see task-detail-mobile-status-row).
  const actionsCluster = (
    <>
      {/* Mission instruments (A11): Grade · Tests · Serves. Hidden on phones. */}
      <Instruments task={task} />
      {/* AC4 (A14): at the design gate the ONE primary action is the gate
          card's "Approve — start building" (which IS the resume/CTA path). The
          header CTA (Launch OR Resume) is SUPPRESSED here so two primaries
          never compete at the highest-stakes moment; it returns the instant the
          gate lifts. Resume stays reachable in the ⋯ menu. */}
      {missionState !== "designgate" && cta === "launch" && (
        <LaunchCTA task={task} onError={setCtaError} />
      )}
      {missionState !== "designgate" && cta === "resume" && (
        <ResumeCTA task={task} onError={setCtaError} iconOnly={isCompact} />
      )}
      {missionState !== "designgate" && cta === "terminal" && <OpenTerminalButton taskId={task.taskId} iconOnly={isCompact} />}
      <HeaderMenu
        task={task}
        onOpenEditTask={() => setEditOpen(true)}
        onRename={handleRename}
        onOpenProjectPicker={() => setProjectPickerOpen(true)}
        onDeleteClick={handleDeleteClick}
        onToggleDebug={() => setShowDebug((v) => !v)}
        showDebug={showDebug}
      />
    </>
  );

  return (
    <>
    <header
      // A05: `.mc-top` = anthracite ground + the scoped light --color-* flip so the
      // breadcrumb / title / meta read white on taupe. Asymmetric desktop padding
      // (17px 28px 17px 22px) lands the back-arrow glyph on the shared 32px gutter.
      // Phone splits into two rows (top: back+title+actions, bottom: status pills)
      // so items-center never centers against the whole two-line block.
      className={
        isCompact
          ? "mc-top relative flex w-full flex-col gap-2 px-3 py-2"
          : "mc-top relative flex w-full items-center gap-2 px-3 py-2 md:gap-4 md:py-[17px] md:pl-[22px] md:pr-[28px]"
      }
      data-testid="task-detail-header"
    >
      <style>{STATE_BADGE_KEYFRAMES}</style>
      {isCompact ? (
        <>
          <div className="flex min-w-0 items-center gap-2">
            <Link to="/" className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-[var(--color-muted,#6b7280)] transition hover:text-[var(--color-text,#1a1a1a)]" aria-label="Back to board" data-testid="task-detail-back">
              <ArrowLeft size={16} />
            </Link>
            {/* `flex` is load-bearing here, not decorative: TitleEdit's phone
                button is `inline-flex`, which sizes to its own content by
                shrink-to-fit rather than the parent's clamped width — without
                a `display:flex` parent the title renders at full intrinsic
                width and overlaps the actions cluster instead of eliding. */}
            <div className="flex min-w-0 flex-1" data-testid="task-detail-title-row">
              <TitleEdit ref={titleRef} task={task} />
            </div>
            <div className="flex shrink-0 items-center gap-1.5" data-testid="task-detail-actions">
              {!isPhone && <button
                type="button"
                onClick={toggleExpanded}
                aria-pressed={expanded}
                aria-label={expanded ? "Restore page layout" : "Expand terminal"}
                title={expanded ? "Restore page layout" : "Expand terminal"}
                data-testid="task-detail-expand-terminal"
                className="mc-expand-term inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] text-[var(--color-muted,#6b7280)] transition hover:text-[var(--color-text,#1a1a1a)]"
              >
                {expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
              </button>}
              {actionsCluster}
            </div>
          </div>

          {/* Status row sits below the title row, left-padded 44px (back-arrow
              width, matching its restored 44px touch target) + 8px (gap) so the
              pills visually align under the title text, not under the back arrow. */}
          <div className={`flex min-w-0 flex-wrap items-center gap-x-2 pl-[52px]${missionState === "designgate" ? "" : " mc-top-extra"}`} data-testid="task-detail-mobile-status-row">
            <StateBadge state={task.state} />
            {missionState === "designgate" && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-warn-tint px-2.5 py-0.5 text-[12px] font-semibold text-warn" data-testid="mission-awaiting-approval">
                <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--warn-solid)]" style={{ animation: "taskDetailPulseDot 1.5s infinite" }} />
                Awaiting approval
              </span>
            )}
            {/* Description sits NEXT TO the status pill (inline), its body
                unfolding on a full line below when opened. */}
            {task.description?.trim() ? <TaskDescriptionDisclosure task={task} inline /> : null}
          </div>
          {/* "Move to project…" in the menu opens this (anchor only, no chip). */}
          <ProjectChipMenu task={task} open={projectPickerOpen} onOpenChange={setProjectPickerOpen} />
        </>
      ) : (
        <>
          <Link to="/" className="inline-flex items-center justify-center text-[var(--color-muted,#6b7280)] transition hover:text-[var(--color-text,#1a1a1a)]" aria-label="Back to board" data-testid="task-detail-back">
            <ArrowLeft size={16} />
          </Link>

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <nav className="mc-crumb inline-flex items-center gap-1.5 text-[12px] text-[var(--color-muted,#6b7280)]" aria-label="Breadcrumb" data-testid="task-detail-breadcrumb">
              <Link to="/" className="crumb-link transition hover:text-[var(--color-text,#1a1a1a)]" data-testid="task-detail-crumb-board">Board</Link>
              <ChevronRight size={10} aria-hidden="true" className="opacity-50" />
              <Link to="/projects" className="crumb-link truncate transition hover:text-[var(--color-text,#1a1a1a)]" data-testid="task-detail-crumb-project">{projectName}</Link>
            </nav>

            <div className="relative flex min-w-0 items-center gap-2.5" data-testid="task-detail-title-row">
              <TitleEdit ref={titleRef} task={task} />
              <StateBadge state={task.state} />
              {missionState === "designgate" && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-tint px-2.5 py-0.5 text-[12px] font-semibold text-warn" data-testid="mission-awaiting-approval">
                  <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--warn-solid)]" style={{ animation: "taskDetailPulseDot 1.5s infinite" }} />
                  Awaiting approval
                </span>
              )}
              <ProjectChipMenu task={task} open={projectPickerOpen} onOpenChange={setProjectPickerOpen} />
            </div>

            {/* Description toggle sits NEXT TO the meta line (same wrapping row);
                its unfolded body takes a full line below (`inline`). */}
            <MissionMetaLine
              task={task}
              startedAt={startedAt}
              lastEventAt={lastEventAt}
              modelName={modelName}
              trailing={task.description?.trim() ? <TaskDescriptionDisclosure task={task} inline /> : null}
            />
          </div>

          <div className="flex items-center gap-2" data-testid="task-detail-actions">
            {actionsCluster}
          </div>
        </>
      )}

      {ctaError && (
        <span role="alert" className="absolute z-10 right-6 top-full mt-1 rounded bg-[var(--color-error,#DC2626)]/10 px-2 py-0.5 text-[12px]" style={{ color: "var(--color-error, #DC2626)" }} data-testid="task-detail-cta-error">
          {ctaError}
        </span>
      )}

      {showDebug && (
        <div className="absolute left-0 right-0 top-full z-40 border-b border-[var(--color-border,#e0dbd4)] bg-[var(--color-bg,#f5f0eb)] px-6 py-2" data-testid="task-detail-session-metadata">
          <SessionMetadata task={task} />
        </div>
      )}

      <ConfirmDeleteDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        task={task}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          deleteMut.mutate(task.taskId, { onSuccess: () => navigate("/") });
        }}
      />

      <EditTaskModal open={editOpen} onOpenChange={setEditOpen} task={task} />
    </header>
    {/* Launch failure (FR-01.61, A17): a launch_failed / jsonl_missing task is
        no longer silent in the header — the SAME words as the board surfaces,
        plus Retry / Resume recovery. */}
    {isLaunchFailure && cta !== "terminal" && (
      <div className="w-full px-3 pb-2 md:px-[22px]" data-testid="task-detail-failure-row">
        <LaunchFailureRecovery task={task} onError={setCtaError} />
      </div>
    )}
    </>
  );
}
