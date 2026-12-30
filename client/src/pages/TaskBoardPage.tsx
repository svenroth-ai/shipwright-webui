/*
 * Task Board — kanban view with header dropdown + 3-column grid.
 *
 * Iterate 3 remediation Phase B1 (2026-04-20):
 *   - Header rebuild: h1/subtitle removed; <ProjectFilterDropdown> IS the
 *     title region per mockup `webui/designs/screens/kanban-with-projects.html`.
 *   - Right-side actions: PreviewButton + CreateMenuSplitButton (unchanged
 *     behavior; restyled per mockup).
 *   - 3 columns (Draft / In progress / Done) with per-column colored top
 *     border + tinted bg + uppercase 13px header + count pill. No state
 *     renames — visual change only.
 *   - Status + Phase chip rows: deferred to Phase C. See
 *     project-docs/ADRs/ADR-045-taskboard-status-phase-chips-deferred.md.
 *   - Global `i` shortcut retained.
 *
 * Iterate 3 remediation v2 — Surface 1 (2026-04-21):
 *   - Board/List view toggle in the header (default: board). View persists
 *     to localStorage ("webui.taskBoardView") + URL ?view=list.
 *   - Column board uses wider gaps (20px) + wider horizontal padding
 *     (28px) so the 3-column layout breathes at 1280px. Per-column top
 *     stripes unchanged (3px), draft stripe color tightened to a
 *     perceptible shade against the warm-beige page bg.
 *
 * Iterate 3.7d-b1 (2026-04-22):
 *   - Board centered inside a 1600px max-width container so ultra-wide
 *     monitors get symmetric whitespace instead of a left-anchored board.
 *     Board still fills the width up to 1600px — no regression on 1280px.
 *   - Column gutter bumped 20 → 32px so the 3-column layout breathes.
 *   - List view rebuilt as a proper <table> (moved into TaskList.tsx).
 *
 * Iterate 3.7e-b1 (2026-04-22):
 *   - Columns widened 320 → 360 px; gutter 32 → 40 px (plan S1.1).
 *   - Status filter (multi-select; all selected = no filter). Phase filter is
 *     hidden entirely while ADR-045 is deferred (task.phase not populated).
 *
 * iterate-2026-07-17-onphoto-legibility-fix: the status filter is now the
 *   compact filter funnel (BoardStatusFilter), replacing the retired
 *   bare-on-photo StatusPillRow strip. Filtering behaviour is unchanged.
 *
 * Preserved testids:
 *   task-board-page, task-board-header, task-board-columns,
 *   column-draft, column-in-progress, column-done,
 *   create-menu-*, preview-button, task-card-<id>.
 * New testids (iterate 3.7c-1):
 *   view-toggle-root, view-toggle-board, view-toggle-list,
 *   task-list-view, task-list-row-<id>.
 * Iterate 3.7d-b1: the kanban columns container also carries
 *   `data-page-container="true"` as a style hook (no new testid needed —
 *   the existing `task-board-columns` testid remains the board root).
 * Status filter funnel testids (iterate-2026-07-17-onphoto-legibility-fix):
 *   board-filter-menu-trigger, board-filter-menu, board-filter-menu-all,
 *   board-filter-menu-item-<state>.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  ActionDefinition,
  ExternalTask,
} from "../lib/externalApi";
import { useWithSwCards } from "../hooks/useSwCards";
import { SwRefreshingLine } from "../components/common/SwRefreshingLine";
import { useExternalTasks } from "../hooks/useExternalTasks";
import { useProjects } from "../hooks/useProjects";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useProjectActions } from "../hooks/useProjectActions";
import { useRunConfig } from "../hooks/useRunConfig";
import { TaskBoardBody } from "../components/external/TaskBoardBody";
import { PhoneBoard } from "../components/external/PhoneBoard";
import { TaskDialogHost } from "../components/external/TaskDialogHost";
import { ViewToggle, type TaskBoardView } from "../components/external/ViewToggle";
import { CreateControls } from "../components/external/CreateControls";
import { ProjectFilterDropdown } from "../components/external/ProjectFilterDropdown";
import { ComplianceGradeSlot } from "../components/compliance/ComplianceGradeBadge";
import { BoardFilterToolbar } from "../components/external/BoardFilterToolbar";
import { useBoardFilters } from "../hooks/useBoardFilters";
import { useOrgChartPresence } from "../hooks/useOrgChartPresence";
import { PageHead } from "../components/common/PageHead";
import { DensityToggle } from "../components/command/DensityToggle";
import { useCreateActionParam } from "../hooks/useCreateActionParam";
import { useTabletTools, useWidthClass } from "../hooks/useWidthClass";
import { TabletBoardFilters } from "../components/external/TabletBoardFilters";
import { NewIssueModal } from "../components/external/NewIssueModal";
import { PipelineLaneCard } from "../components/external/PipelineLaneCard";
import { CampaignsLane } from "../components/external/CampaignsLane";
import { ContinuePipelineModal } from "../components/external/ContinuePipelineModal";
import { resolveRunMode } from "../lib/run-config-v2";
import { assistantChatKey, listAssistantWork } from "../lib/assistantChatApi";
import { UNASSIGNED_PROJECT_ID } from "../lib/projectIds";

/** Synthetic action id used by the "Continue Pipeline" entry. Routed
 * separately from real catalog actions: clicking it opens
 * ContinuePipelineModal, not NewIssueModal. */
const CONTINUE_PIPELINE_ACTION_ID = "continue-pipeline";

const VIEW_STORAGE_KEY = "webui.taskBoardView";
const VIEW_URL_PARAM = "view";

function readStoredView(): TaskBoardView {
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY);
    return v === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

export default function TaskBoardPage() {
  const queryClient = useQueryClient();
  const { activeProjectId } = useProjectFilter();
  // Phone: the project picker is the app bar's title; view, density and the
  // filters live in the board's filter sheet (PhoneBoard).
  const isPhone = useWidthClass() === "compact";
  const tabletTools = useTabletTools();
  const boardRef = useRef<HTMLDivElement>(null);
  const tabletFiltersRef = useRef<HTMLButtonElement>(null);
  const focusBoardTools = () => {
    const header = boardRef.current?.querySelector('.page-head');
    const replacement = tabletFiltersRef.current
      ?? header?.querySelector<HTMLElement>('.board-view-switch [aria-checked="true"]')
      ?? header?.querySelector<HTMLElement>('.page-head-search input, .page-head-search-toggle');
    replacement?.focus();
    return Boolean(replacement && document.activeElement === replacement);
  };
  // iterate 3.7h (2026-04-22): use the GLOBAL (projectId-less) cache entry —
  // ProjectFilterDropdown also uses this so both consumers share it. Filter
  // happens client-side below via `projectFiltered`. The per-filter query-key
  // approach tried in 3.7f caused a cache-drift visual glitch when toggling
  // "All projects" from a single project (columns briefly empty while the
  // new key fetched). Single cache entry = zero drift.
  const { data: stored = [], isLoading, isError: tasksError, refetch: refetchTasks } = useExternalTasks();
  const tasks = useWithSwCards(stored);
  const { data: projects = [] } = useProjects();
  const [searchParams, setSearchParams] = useSearchParams();

  // View state — URL wins on mount, falls back to localStorage.
  const [view, setViewState] = useState<TaskBoardView>(() => {
    const urlView = searchParams.get(VIEW_URL_PARAM);
    if (urlView === "list" || urlView === "board") return urlView;
    return readStoredView();
  });

  const setView = useCallback(
    (next: TaskBoardView) => {
      setViewState(next);
      try {
        localStorage.setItem(VIEW_STORAGE_KEY, next);
      } catch {
        /* ignore */
      }
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === "board") {
            p.delete(VIEW_URL_PARAM);
          } else {
            p.set(VIEW_URL_PARAM, next);
          }
          return p;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Resolve the actions schema for the active project. When "All projects"
  // is selected, fall back to the first real project so the dropdown still
  // shows something — the modal itself re-picks the project at launch time.
  const realProjects = useMemo(
    () => projects.filter((p) => !p.synthesized && p.id !== UNASSIGNED_PROJECT_ID),
    [projects],
  );
  const resolvedProjectId = useMemo<string | null>(() => {
    if (activeProjectId && activeProjectId !== UNASSIGNED_PROJECT_ID) {
      return activeProjectId;
    }
    return realProjects[0]?.id ?? null;
  }, [activeProjectId, realProjects]);

  const actionsQuery = useProjectActions(resolvedProjectId);
  const baseActionsList: ActionDefinition[] = actionsQuery.data?.actions ?? [];

  // iterate/multi-session-run-orchestrator-v2 — Pipelines lane.
  // Polls run-config for the active project; renders a MasterTaskCard
  // when a v2 config exists. Missing / v1 / invalid → no lane.
  const runConfigQuery = useRunConfig(resolvedProjectId);
  const activeProjectMeta = useMemo(
    () => projects.find((p) => p.id === resolvedProjectId) ?? null,
    [projects, resolvedProjectId],
  );

  // Continue Pipeline menu entry availability: only when v2 run-config is
  // healthy AND there's at least one ready-to-launch phase_task. Gated on
  // status === "in_progress" so a complete/failed run doesn't expose it.
  const continuePipelineAvailable =
    runConfigQuery.data?.status === "ok" &&
    runConfigQuery.data.config.status === "in_progress" &&
    runConfigQuery.data.readyToLaunchTasks.length > 0 &&
    // Single-session runs are driven by the /shipwright-run master (no per-phase
    // Continue) — the menu entry is a multi-session-only affordance (W3).
    resolveRunMode(runConfigQuery.data.config) !== "single_session";

  const actionsList: ActionDefinition[] = useMemo(() => {
    if (!continuePipelineAvailable) return baseActionsList;
    const synthetic: ActionDefinition = {
      id: CONTINUE_PIPELINE_ACTION_ID,
      label: "Continue Pipeline",
      kind: "external_launch",
      description:
        "Resume the next phase of an in-progress Shipwright pipeline.",
    } as ActionDefinition;
    return [...baseActionsList, synthetic];
  }, [baseActionsList, continuePipelineAvailable]);

  // iterate 3.7h: client-side project filter against the single global
  // task list. ProjectFilterDropdown uses the same underlying cache entry,
  // so switching filters is a pure React re-render with no fetch wait.
  const projectFiltered = useMemo<ExternalTask[]>(() => {
    if (activeProjectId === null) return tasks;
    return tasks.filter((t) => t.projectId === activeProjectId);
  }, [tasks, activeProjectId]);

  // Every board filter axis (session state, task state, tags, search, lead
  // tags, claim) + the derived filtered list live in useBoardFilters; their
  // controls render in <BoardFilterToolbar>. BellDot reads/writes the SAME Set
  // entry the Bot menu's "Waiting on PO" checkbox uses — no independent state.
  const filters = useBoardFilters(projectFiltered);
  const { claimFilter, clearClaimFilter, filteredTasks, noFilterMatches, clearAllFilters } = filters;

  // iterate-2026-09-26-runtime-badge-and-leads-gate (external plan review
  // finding): ClaimFilterToggle disappears on a confirmed absent org-chart
  // presence, but its own `claimFilter` boolean lives in useBoardFilters and
  // would otherwise keep silently filtering the board with no visible
  // control left to turn it off. Clearing it here — not just hiding the
  // button — means an already-active filter genuinely stops applying the
  // moment presence resolves to absent, rather than leaving an invisible
  // stuck filter. useOrgChartPresence() is a shared cached query (same
  // instance ClaimFilterToggle/LeadTagFilterToolbarGroup already call) — no
  // extra fetch.
  const claimFilterOrgPresence = useOrgChartPresence();
  const work = useQuery({queryKey:[...assistantChatKey,"board"],queryFn:listAssistantWork,enabled:claimFilterOrgPresence==="present",retry:false,refetchInterval:30_000});
  const assignments = (work.data?.work ?? []).filter(item =>
    (!item.taskId || !tasks.some(task=>task.taskId===item.taskId)) &&
    ["open","working","returned","closed","revoked"].includes(item.status) &&
    (activeProjectId === null || activeProjectId === UNASSIGNED_PROJECT_ID) &&
    !filters.statusFilter.size && !filters.taskStateFilter.size && !filters.leadTagFilter.size && !filters.tagFilter.size && !filters.claimFilter &&
    filters.search.trim().toLowerCase().split(/\s+/).every(term=>item.brief.toLowerCase().includes(term))
  );
  useEffect(() => {
    if (claimFilterOrgPresence === "absent" && claimFilter) clearClaimFilter();
  }, [claimFilterOrgPresence, claimFilter, clearClaimFilter]);

  // NewIssueModal state — singleton per page.
  const [modalAction, setModalAction] = useState<ActionDefinition | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // Set ONLY by the All-Projects cascade (the chosen project). null = flat /
  // single-project mode → modal tracks the active project as before.
  const [modalProjectId, setModalProjectId] = useState<string | null>(null);
  // Continue Pipeline modal — separate singleton; routed from the same
  // dropdown but never overlaps with NewIssueModal.
  const [continuePipelineOpen, setContinuePipelineOpen] = useState(false);

  const openModal = useCallback((a: ActionDefinition, projectId?: string) => {
    if (a.id === CONTINUE_PIPELINE_ACTION_ID) {
      setContinuePipelineOpen(true);
      return;
    }
    setModalProjectId(projectId ?? null);
    setModalAction(a);
    setModalOpen(true);
  }, []);

  // The modal's catalog comes from the cascade-chosen project (cache-hit from
  // the cascade's own fetch) when set; else the resolved/active project.
  const modalActionsQuery = useProjectActions(modalProjectId ?? resolvedProjectId);

  // A21 (FR-01.65): the palette's "Launch" entries deep-link here as
  // `?create=<actionId>`; open the REAL create modal for that action.
  useCreateActionParam(actionsList, openModal);

  // Global `i` shortcut — open the New Iterate modal (FR-03.14).
  useEffect(() => {
    const listener = (ev: KeyboardEvent) => {
      if (ev.key !== "i" && ev.key !== "I") return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      // Ignore while the user is typing in an input / textarea / contenteditable.
      const target = ev.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (target.isContentEditable) return;
      }
      // Don't fire when the modal is already open (avoid re-opening on keystroke).
      if (modalOpen) return;

      const iterate = actionsList.find((a) => a.id === "new-iterate");
      if (iterate) {
        ev.preventDefault();
        openModal(iterate);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [actionsList, modalOpen, openModal]);

  const bodyProps = {
    isLoading,
    tasksError,
    onRetryTasks: () => void refetchTasks(),
    noFilterMatches:noFilterMatches && assignments.length === 0,
    assignments,
    onClearFilters: clearAllFilters,
    view,
    projectFiltered,
    filteredTasks,
    canCreate: actionsList.some((a) => a.id === "new-plain"),
    // "New task" opens the New Task dialog (the plain-session action),
    // not the Intent Wizard.
    onCreate: () => {
      const plain = actionsList.find((a) => a.id === "new-plain");
      if (plain) openModal(plain);
    },
  };

  return (
    <div ref={boardRef}
      className="flex h-full flex-col bg-[var(--color-bg)]"
      data-testid="task-board-page"
    >
      {/* A05: shared <PageHead>. The board's "title" is the project switcher
          (PageHead's `left` slot); `chrome-dark-controls` flips the --color-*
          aliases so the controls read on taupe. The compliance pill (FR-01.43)
          shows for one selected project only — a grade cannot be aggregated. */}
      <ComplianceGradeSlot projectId={activeProjectId} inSheet={tabletTools} fallbackFocus={focusBoardTools}>
        {(grade) => <PageHead title="Task board"
          testId="task-board-header"
          singleRow={tabletTools}
          searchPlacement={isPhone ? "start" : "end"}
          leftClassName="chrome-dark-controls"
          toolsClassName="chrome-dark-controls"
          actionsClassName="chrome-dark-controls"
          search={{
            value: filters.search,
            onChange: filters.setSearch,
            label: "Filter tasks by title or description",
            placeholder: "Filter tasks…",
            testId: "board-search-input",
          }}
          left={<>
            <ProjectFilterDropdown fluid={isPhone || tabletTools} />
            {!tabletTools && grade}
            {!isPhone && !tabletTools && <div className="board-head-divider h-6 w-px bg-[var(--color-border)]" aria-hidden="true" />}
          </>}
          tools={isPhone ? undefined : tabletTools ? (
            <TabletBoardFilters filters={filters} view={view} onViewChange={setView} projectGrade={grade} triggerRef={tabletFiltersRef} focusReplacement={focusBoardTools} />
          ) : (
            <>
              <ViewToggle value={view} onChange={setView} />
              <BoardFilterToolbar filters={filters} />
              <DensityToggle />
            </>
          )}
          actions={
            <CreateControls
              activeProjectId={activeProjectId}
              resolvedProjectId={resolvedProjectId}
              realProjects={realProjects}
              actionsList={actionsList}
              actionsLoading={actionsQuery.isLoading}
              previewEnabled={Boolean(actionsQuery.data?.preview.enabled)}
              previewReadyTimeoutSeconds={actionsQuery.data?.preview.ready_timeout_seconds ?? null}
              tabletTools={tabletTools}
              onSelect={openModal}
            />
          }
        />}
      </ComplianceGradeSlot>

      {/* Body — board (kanban) or list; render-state chain lives in
          TaskBoardBody (extracted so this grandfathered, size-capped file
          does not grow — see its own docstring for the layout rationale).
          On a phone it sits on a solid stone ground; elsewhere the wrapper
          has no box of its own. */}
      <div className={isPhone ? "board-scroll board-stone" : "board-scroll contents"}>
        <SwRefreshingLine projectId={activeProjectId} grade={Boolean(activeProjectId)} className="page-container w-full pt-3" />
        {/* Pipelines lane (campaign webui-pipeline-convergence W3). The lane
            host picks the representation by run mode: single_session → the
            campaign-like SingleSessionRunCard; anything else (multi_session,
            retired / standalone, mode-less legacy) → MasterTaskCard. Returns
            null for missing / v1 / invalid run-config or no resolved project. */}
        <PipelineLaneCard runConfig={runConfigQuery.data} project={activeProjectMeta} />

        {/* FR-01.31/33 — Campaigns lane. Hidden entirely when nothing is
            visible AND nothing is dismissed. */}
        <CampaignsLane projectId={resolvedProjectId} project={activeProjectMeta} />

        <TaskDialogHost tasks={tasks}>
          {isPhone ? (
            <PhoneBoard {...bodyProps} filters={filters} onViewChange={setView} />
          ) : (
            <TaskBoardBody {...bodyProps} />
          )}
        </TaskDialogHost>
      </div>

      <NewIssueModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        action={modalAction}
        projectActions={modalActionsQuery.data}
        initialProjectId={modalProjectId ?? undefined}
        onTaskCreated={() => {
          // Invalidate the external-tasks list so the new Draft row
          // appears immediately instead of waiting up to 2s for the
          // next refetchInterval tick. Phase A3 — iterate 3 remediation.
          void queryClient.invalidateQueries({ queryKey: ["external-tasks"] });
        }}
      />
      <ContinuePipelineModal
        open={continuePipelineOpen}
        onOpenChange={setContinuePipelineOpen}
        project={activeProjectMeta}
        runConfig={runConfigQuery.data}
      />
    </div>
  );
}
