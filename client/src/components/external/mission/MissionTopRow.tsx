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

import { useCallback, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";

import type { ExternalTask } from "../../../lib/externalApi";
import { useProjects } from "../../../hooks/useProjects";
import { useDeleteExternalTask } from "../../../hooks/useExternalTasks";
import { ctaFor } from "../../../lib/headerCta";
import { isReadOnlyTask, swReopenable, swResumable, swStoppable } from "../../../lib/swBoard";
import { useIsCompactViewport } from "../../../hooks/useIsCompactViewport";
import { useTaskDetailLayout } from "../../../hooks/useTaskDetailLayout";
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
import { useHeaderAlert } from "./useHeaderAlert";
import { SwHeaderStatus } from "./SwHeaderStatus";
import { LaunchFailureRecovery } from "../TaskDetailHeader/LaunchFailureRecovery";
import { TitleEdit } from "../TaskDetailHeader/TitleEdit";
import { HeaderMenu } from "../TaskDetailHeader/HeaderMenu";
import { useTerminalExpanded } from "../../../hooks/useTerminalExpanded";
import { useTaskViewContext } from "../../../contexts/TaskViewContext";
import { Instruments } from "./Instruments";
import { MissionMetaLine } from "./MissionMetaLine";
import { TabletTaskLinks } from "./TabletTaskLinks";
import { TaskCardPhaseBadge } from "../TaskCardPhaseBadge";
import { TaskStateBadge } from "../TaskStateBadge";
import { OpenTerminalButton } from "../OpenTerminalButton";

interface Props {
  task: ExternalTask;
  /** Model label from TaskDetailPage's single transcript poller (campaign D15). */
  modelName?: string | null;
}

export function MissionTopRow({ task, modelName }: Props) {
  const projectsQ = useProjects();
  const deleteMut = useDeleteExternalTask();
  const navigate = useNavigate();
  // Phone and tablet: no breadcrumb, the status sits on the title row, Grade ·
  // Tests · Serves under it (a real phone: in Info; a tablet in the four-tab layout
  // also shows Shiplog here; no project pill, a task is moved from its menu). A tablet from 1024px keeps the meta line.
  const narrow = useIsCompactViewport();
  const { phone: phoneLayout, tablet } = useTaskDetailLayout();
  const isCompact = narrow || tablet || phoneLayout;
  // A real phone shows the status as a dot; a wider screen has room for the word.
  const smallScreen = useWidthClass() === "compact";
  // The cluster's shared mission-state derivation (A11) — drives the additive
  // design-gate pill; never re-derived (DO-NOT #16, no JSONL-mtime staleness).
  const missionState = useMissionState(task);
  // Compact "expand terminal": hides the page chrome below this bar via a
  // <html> flag (styles/keyboard-fit.css); the toggle lives HERE, in the header,
  // never over the terminal where it would cover status messages.
  const [expanded, toggleExpanded] = useTerminalExpanded();

  const { alert: ctaError, onCtaError: setCtaError, onStopError } = useHeaderAlert(task.taskId, task.state);
  const [stopSentFor, setStopSentFor] = useState<string | null>(null);
  const onStopPending = useCallback((pending: boolean) => setStopSentFor(pending ? task.taskId : null), [task.taskId]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const titleRef = useRef<EditableTaskTitleHandle | null>(null);

  // A Shipwright 2.0 change is only shown: no start, menu, rename or move, and no start time (the card's date is the delivery).
  const readOnly = isReadOnlyTask(task);
  const view = useTaskViewContext().view;
  const cta = readOnly ? (swResumable(task) ? "resume" : "none") : ctaFor(task, view === "chat");
  const isLaunchFailure = task.state === "launch_failed" || task.state === "jsonl_missing";

  const projectName = useMemo(() => {
    const list = projectsQ.data ?? [];
    const found = list.find((p) => p.id === task.projectId);
    if (found) return found.name;
    if (task.projectId === "unassigned") return "Unassigned";
    return task.projectId;
  }, [projectsQ.data, task.projectId]);

  const startedAt = readOnly ? "" : (task.launchedAt ?? task.firstJsonlObservedAt ?? task.createdAt);
  const lastEventAt = task.lastJsonlSeenMtimeMs
    ? new Date(task.lastJsonlSeenMtimeMs).toISOString()
    : undefined;

  const descriptionToggle = task.description?.trim() ? <TaskDescriptionDisclosure task={task} inline /> : null;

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
      {/* Mission instruments (A11): Grade · Tests · Serves, desktop place. */}
      {!isCompact && <Instruments task={task} />}
      {/* AC4 (A14): at the design gate the ONE primary action is the gate
          card's "Approve — start building" (which IS the resume/CTA path). The
          header CTA (Launch OR Resume) is SUPPRESSED here so two primaries
          never compete at the highest-stakes moment; it returns the instant the
          gate lifts. Resume stays reachable in the ⋯ menu. */}
      {missionState !== "designgate" && cta === "launch" && (
        <LaunchCTA task={task} onError={setCtaError} />
      )}
      {missionState !== "designgate" && cta === "resume" && (
        // A 2.0 refusal outlives the state changes its own request causes, as a refused "Stop run" does.
        <ResumeCTA task={task} onError={readOnly ? onStopError : setCtaError} iconOnly={narrow} />
      )}
      {missionState !== "designgate" && cta === "terminal" && <OpenTerminalButton taskId={task.taskId} iconOnly={narrow} />}
      {(!readOnly || swStoppable(task) || swReopenable(task)) && <HeaderMenu
        task={task}
        onOpenEditTask={() => setEditOpen(true)}
        onRename={handleRename}
        onOpenProjectPicker={() => setProjectPickerOpen(true)}
        onDeleteClick={handleDeleteClick}
        onDeleteAsk={() => setConfirmDeleteOpen(true)}
        onToggleDebug={() => setShowDebug((v) => !v)}
        showDebug={showDebug}
        onStopError={onStopError}
        onStopPending={onStopPending}
      />}
    </>
  );

  return (
    <>
    <header
      // A05: `.mc-top` = anthracite ground + the scoped light --color-* flip so the
      // breadcrumb / title / meta read white on taupe. Asymmetric desktop padding
      // (17px 28px 17px 22px) lands the back-arrow glyph on the shared 32px gutter.
      // Phone and tablet: back, the title block, the actions.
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
            <div className="flex min-w-0 flex-1 flex-col">
              {/* `flex` is load-bearing: the title button sizes to its content
                  unless a flex parent clamps it, and would overlap the actions
                  instead of eliding. */}
              <div className="flex min-w-0 items-center gap-2" data-testid="task-detail-title-row">
                <TitleEdit ref={titleRef} task={task} readOnly={readOnly} />
                <StateBadge state={task.state} dotOnly={smallScreen} />
                {missionState === "designgate" && (
                  <span className={smallScreen ? "inline-flex shrink-0 items-center" : "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-warn-tint px-2.5 py-0.5 text-[12px] font-semibold text-warn"} title={smallScreen ? "Awaiting approval" : undefined} data-testid="mission-awaiting-approval">
                    <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--warn-solid)]" style={{ animation: "taskDetailPulseDot 1.5s infinite" }} />
                    <span className={smallScreen ? "sr-only" : undefined}>Awaiting approval</span>
                  </span>
                )}
              </div>
              {!smallScreen && (
                <div className="task-head-sub mc-top-extra flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1" data-testid="task-detail-sub-row">
                  <Instruments task={task} />
                  {phoneLayout && <TabletTaskLinks />}
                  <TaskStateBadge taskStateId={task.taskStateId} taskId={task.taskId} />
                  {phoneLayout || narrow ? <><TaskCardPhaseBadge task={task} testId="task-detail-phase" />{!phoneLayout && descriptionToggle}</> : (
                    <MissionMetaLine task={task} startedAt={startedAt} lastEventAt={lastEventAt} modelName={modelName} trailing={descriptionToggle} />
                  )}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5" data-testid="task-detail-actions">
              {/* Phone layout: "Expand terminal" sits beside the task tabs. */}
              {narrow && !phoneLayout && !readOnly && <button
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
          {/* "Move to project…" in the menu opens this (anchor only, no chip). */}
          {!readOnly && <ProjectChipMenu task={task} open={projectPickerOpen} onOpenChange={setProjectPickerOpen} />}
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
              <TitleEdit ref={titleRef} task={task} readOnly={readOnly} />
              <StateBadge state={task.state} />
              {missionState === "designgate" && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-tint px-2.5 py-0.5 text-[12px] font-semibold text-warn" data-testid="mission-awaiting-approval">
                  <span className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--warn-solid)]" style={{ animation: "taskDetailPulseDot 1.5s infinite" }} />
                  Awaiting approval
                </span>
              )}
              {!readOnly && <ProjectChipMenu task={task} open={projectPickerOpen} onOpenChange={setProjectPickerOpen} />}
            </div>

            {/* Description toggle sits NEXT TO the meta line (same wrapping row);
                its unfolded body takes a full line below (`inline`). */}
            <MissionMetaLine
              task={task}
              startedAt={startedAt}
              lastEventAt={lastEventAt}
              modelName={modelName}
              trailing={<><TaskStateBadge taskStateId={task.taskStateId} taskId={task.taskId} />{descriptionToggle}</>}
            />
          </div>

          <div className="flex items-center gap-2" data-testid="task-detail-actions">
            {actionsCluster}
          </div>
        </>
      )}

      {!readOnly && ctaError && (
        <span role="alert" className="absolute z-10 right-6 top-full mt-1 rounded px-2 py-0.5 text-[12px] bg-[var(--color-error,#DC2626)]/10" style={{ color: "var(--color-error, #DC2626)" }} data-testid="task-detail-cta-error">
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
    {/* A 2.0 change: in the flow below the header, so it covers neither its status line nor the Shiplog button. */}
    {readOnly && ctaError && (
      <div className="flex w-full justify-end px-3 py-1 md:px-[22px]">
        <span role="alert" className="min-w-0 break-words rounded bg-white px-2 py-0.5 text-[12px] shadow" style={{ color: "var(--color-error, #DC2626)" }} data-testid="task-detail-cta-error">
          {ctaError}
        </span>
      </div>
    )}
    {readOnly && <SwHeaderStatus task={task} stopSent={stopSentFor === task.taskId} onError={setCtaError} />}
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
