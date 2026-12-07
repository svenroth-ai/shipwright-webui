/*
 * TriagePage — one aggregated list of `<project>/.shipwright/triage.jsonl`
 * items (iterate-2026-11-08-triage-page-redesign, FR-01.30). Board-style
 * header toolbar (project filter, filter funnel, group, sort), summary pills,
 * active-filter chips, collapsible dark lanes of rows (project lanes can be put
 * in the user's own order) and a read-only Parked lane. The whole view is saved
 * in the browser; the project choice is its own (not the Board's) and starts on All.
 *
 * Every entry is a `{projectId, item}` pair — triage ids can repeat across
 * projects — and every action is bound to the entry's own project.
 *
 * Fix now hands a FixNowIntent up; this page owns the NewIssueModal so it
 * survives the detail modal closing (iterate-2026-05-21).
 */

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useProjects } from "../hooks/useProjects";
import { useProjectActions } from "../hooks/useProjectActions";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useAllTriageItems } from "../hooks/useTriage";
import { useTriageSelection } from "../hooks/useTriageDeepLink";
import { useTriageTaskLinks } from "../hooks/useTriageTaskLinks";
import { useTriageViewState } from "../hooks/useTriageViewState";
import { NewIssueModal } from "../components/external/NewIssueModal";
import { ProjectFilterDropdown } from "../components/external/ProjectFilterDropdown";
import { PageHead } from "../components/common/PageHead";
import { DensityToggle } from "../components/command/DensityToggle";
import { TriageActiveFilters } from "../components/triage/TriageActiveFilters";
import { TriageDetailModal } from "../components/triage/TriageDetailModal";
import { TriageFilterMenu } from "../components/triage/TriageFilterMenu";
import { TriageGroupList } from "../components/triage/TriageGroupList";
import { TriageLane } from "../components/triage/TriageLane";
import { TriageListStates } from "../components/triage/TriageListStates";
import { TriageProjectStatus } from "../components/triage/TriageProjectStatus";
import { SEARCH_MIN_ITEMS, TriageSearch } from "../components/triage/TriageSearch";
import { TriageTiles, type TriageTile } from "../components/triage/TriageTiles";
import { TriageGroupMenu, TriageSortMenu } from "../components/triage/TriageViewMenus";
import type { FixNowIntent } from "../components/triage/fixNowIntent";
import { applyProjectOrder, moveProject } from "../lib/triageProjectOrder";
import { buildBoardModel, type TriageTileFilter } from "../lib/triageBoardModel";
import { getProjectColor } from "../lib/projectColor";

const TILE_LABEL = { none: null, attn: "Critical + High", prog: "In progress" } as const;

interface FixNowModalState {
  open: boolean;
  projectId: string | null;
  intent: FixNowIntent | null;
}

const FIX_NOW_INITIAL: FixNowModalState = { open: false, projectId: null, intent: null };

export default function TriagePage() {
  const { data: projects = [], isSuccess: projectsLoaded } = useProjects();
  const navigate = useNavigate();
  const [activeProjectId, setScopeProjectId] = useState<string | null>(null); // own scope, not the Board's
  const { setActiveProjectId } = useProjectFilter();
  const realProjects = useMemo(() => projects.filter((p) => !p.synthesized), [projects]);
  const projectIds = useMemo(() => realProjects.map((p) => p.id), [realProjects]);

  const view = useTriageViewState();
  const { entries: allEntries, statuses } = useAllTriageItems(projectIds);
  const [tile, setTile] = useState<TriageTileFilter>(null);
  const taskLinks = useTriageTaskLinks(true);
  const linked = useMemo(() => new Set(taskLinks.keys()), [taskLinks]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useTriageSelection(allEntries, statuses, projectsLoaded);
  const [fixNowModal, setFixNowModal] = useState<FixNowModalState>(FIX_NOW_INITIAL);
  const fixNowProjectActions = useProjectActions(fixNowModal.projectId);

  // An id that is no longer a real project falls back to "All projects".
  const scopeId =
    activeProjectId !== null && projectIds.includes(activeProjectId) ? activeProjectId : null;
  const scoped = useMemo(
    () => (scopeId === null ? allEntries : allEntries.filter((e) => e.projectId === scopeId)),
    [allEntries, scopeId],
  );
  const scopedStatuses = useMemo(
    () => (scopeId === null ? statuses : statuses.filter((s) => s.projectId === scopeId)),
    [statuses, scopeId],
  );

  // The lanes follow the user's own project order (drag handle on a lane).
  const groupProjects = useMemo(
    () =>
      applyProjectOrder(
        realProjects.map((p) => ({
          id: p.id,
          name: p.name,
          color: getProjectColor(p.id, p.settings?.color).hsl,
        })),
        view.projectOrder,
      ),
    [realProjects, view.projectOrder],
  );
  const onReorderProject = (movedId: string, overId: string): void => {
    view.setProjectOrder(moveProject(groupProjects.map((p) => p.id), movedId, overId));
  };
  const nameOf = useMemo(() => {
    const m = new Map(realProjects.map((p) => [p.id, p.name] as const));
    return (id: string) => m.get(id) ?? id;
  }, [realProjects]);

  const searchVisible = scoped.filter((e) => e.item.status === "triage").length > SEARCH_MIN_ITEMS;
  const model = useMemo(
    () =>
      buildBoardModel({
        entries: scoped,
        filters: view.filters,
        sort: view.sort,
        groupBy: view.groupBy,
        search: searchVisible ? search : "",
        tile,
        linked,
        projects: groupProjects,
      }),
    [scoped, view.filters, view.sort, view.groupBy, search, searchVisible, tile, linked, groupProjects],
  );

  const onNavigateToBoard = (projectId: string): void => {
    setActiveProjectId(projectId);
    navigate("/");
  };
  const onFixNow = (projectId: string, intent: FixNowIntent): void => {
    setFixNowModal({ open: true, projectId, intent });
  };
  const onTile = (t: TriageTile): void => {
    if (t === "parked") view.setShowParked(!view.filters.showParked);
    else setTile(t !== "open" && tile !== t ? t : null);
  };

  const several = scopeId === null && realProjects.length > 1;
  const projectLabel = (id: string) => (several ? nameOf(id) : undefined);

  return (
    <div className="flex h-full flex-col" style={{ background: "var(--color-bg)" }} data-testid="triage-page">
      <PageHead
        title="Triage"
        small={<span data-testid="triage-header-count">({model.openAll.length})</span>}
        testId="triage-header"
        actionsClassName="chrome-dark-controls"
        actions={
          <>
            <ProjectFilterDropdown showCounts={false} value={scopeId} onChange={setScopeProjectId} />
            <TriageFilterMenu view={view} facets={model.facets} parkedCount={model.parkedAll.length} />
            <TriageGroupMenu groupBy={view.groupBy} onChange={view.setGroupBy} />
            <TriageSortMenu view={view} />
            <DensityToggle />
          </>
        }
      />

      <div className="sb-on-dark flex-1 overflow-y-auto pt-4 pb-10 md:pt-6">
        <div className="page-container density-surface">
          {realProjects.length === 0 ? (
            <p className="text-sm text-[var(--muted)]" data-testid="triage-no-projects">
              No projects registered. Add a project on the Projects page first.
            </p>
          ) : (
            <>
              <TriageTiles
                open={model.openAll.length}
                attention={model.attention}
                inProgress={model.inProgress}
                parked={model.parkedAll.length}
                selected={tile}
                showParked={view.filters.showParked}
                onSelect={onTile}
              >
                <TriageProjectStatus statuses={scopedStatuses} nameOf={nameOf} named={several} />
              </TriageTiles>
              {searchVisible && <TriageSearch value={search} onChange={setSearch} />}
              <TriageActiveFilters
                view={view}
                shown={model.visibleOpen.length}
                total={model.openAll.length}
                tileLabel={TILE_LABEL[tile ?? "none"]}
                onClearTile={() => {
                  setTile(null);
                  setSearch("");
                }}
              />
              <TriageGroupList
                groups={model.groups}
                groupBy={view.groupBy}
                collapsed={view.collapsed}
                onToggle={view.toggleCollapsed}
                projectLabel={projectLabel}
                onOpen={setSelected}
                onFixNow={onFixNow}
                onNavigateToBoard={onNavigateToBoard}
                onReorderProject={onReorderProject}
              />
              {model.visibleParked.length > 0 && (
                <div className="mt-9" data-testid="triage-parked-section">
                  <TriageLane
                    group={{ key: "parked", label: "Parked", entries: model.visibleParked }}
                    showHeader
                    isCollapsed={false}
                    collapsible={false}
                    onToggle={() => undefined}
                    projectLabel={projectLabel}
                    onOpen={setSelected}
                    onFixNow={onFixNow}
                    onNavigateToBoard={onNavigateToBoard}
                  />
                </div>
              )}
              {model.hiddenParked > 0 && !view.filters.showParked && (
                <p className="mt-3 text-xs text-[var(--muted)]" data-testid="triage-parked-hidden-hint">
                  {model.hiddenParked} parked item{model.hiddenParked === 1 ? "" : "s"} hidden — switch on
                  &ldquo;Show parked&rdquo; in the filter menu to see them.
                </p>
              )}
              <TriageListStates
                model={model}
                statuses={scopedStatuses}
                showParked={view.filters.showParked}
                onClear={() => {
                  view.clearFilters();
                  setTile(null);
                  setSearch("");
                }}
              />
            </>
          )}
        </div>
      </div>

      {selected && (
        <TriageDetailModal
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          projectId={selected.projectId}
          item={selected.item}
          projectLabel={projectLabel(selected.projectId)}
          onFixNow={(intent) => onFixNow(selected.projectId, intent)}
          onNavigateToBoard={() => onNavigateToBoard(selected.projectId)}
        />
      )}

      <NewIssueModal
        open={fixNowModal.open}
        onOpenChange={(open) => setFixNowModal((p) => ({ ...p, open }))}
        action={fixNowModal.intent?.action ?? null}
        projectActions={fixNowProjectActions.data}
        initialTitle={fixNowModal.intent?.initialTitle}
        initialDescription={fixNowModal.intent?.initialDescription}
        initialPhaseId={fixNowModal.intent?.initialPhaseId}
        initialPriority={fixNowModal.intent?.initialPriority}
        initialDomain={fixNowModal.intent?.initialDomain}
        initialProjectId={fixNowModal.intent?.projectId}
        fixNowForTriageId={fixNowModal.intent?.triageItemId}
      />
    </div>
  );
}
