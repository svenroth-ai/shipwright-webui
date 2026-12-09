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
 * Fix now hands a FixNowIntent up; the page owns the New Task dialog
 * (TriageFixNowDialog) so it survives the details closing.
 *
 * Phone and tablet (FR-01.38): an entry's details sit beside the list on a
 * desktop or a tablet held sideways, else in a bottom sheet; the page also holds
 * the action forms (TriageActionDialogs). The body reuses the Inbox's layout.
 */

import { Skeleton } from "../components/common/Skeleton";
import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useDetailPanel } from "../hooks/useDetailPanel";
import { useProjects } from "../hooks/useProjects";
import { useProjectFilter } from "../hooks/useProjectFilter";
import { useAllTriageItems } from "../hooks/useTriage";
import { useTriageSelection } from "../hooks/useTriageDeepLink";
import { useTriageTaskLinks } from "../hooks/useTriageTaskLinks";
import { useTriageViewState } from "../hooks/useTriageViewState";
import { DetailProvider } from "../components/common/detailSelection";
import { TriageActionDialogs } from "../components/triage/TriageActionDialogs";
import { TriageActiveFilters } from "../components/triage/TriageActiveFilters";
import { TriageDetailModal } from "../components/triage/TriageDetailModal";
import { TriageGroupList } from "../components/triage/TriageGroupList";
import { useFixNowDialog } from "../components/triage/TriageFixNowDialog";
import { TriagePageHead } from "../components/triage/TriagePageHead";
import { TriageLane } from "../components/triage/TriageLane";
import { TriageListStates } from "../components/triage/TriageListStates";
import { TriageProjectStatus } from "../components/triage/TriageProjectStatus";
import { TriageTiles, type TriageTile } from "../components/triage/TriageTiles";
import { applyProjectOrder, moveProject } from "../lib/triageProjectOrder";
import { buildBoardModel, type TriageTileFilter } from "../lib/triageBoardModel";
import { getProjectColor } from "../lib/projectColor";
import { entryKey } from "../lib/triageFilterSort";
import { useForgetDraftsOnLeave } from "../lib/useDraft";

const TILE_LABEL = { none: null, attn: "Critical + High", prog: "In progress" } as const;

export default function TriagePage() {
  const { data: projects = [], isSuccess: projectsLoaded, isLoading: projectsLoading } = useProjects();
  const navigate = useNavigate();
  const [activeProjectId, setScopeProjectId] = useState<string | null>(null); // own scope, not the Board's
  const { setActiveProjectId } = useProjectFilter();
  const realProjects = useMemo(() => projects.filter((p) => !p.synthesized), [projects]);
  const projectIds = useMemo(() => realProjects.map((p) => p.id), [realProjects]);

  const view = useTriageViewState();
  const { entries: allEntries, statuses } = useAllTriageItems(projectIds);
  const [tile, setTile] = useState<TriageTileFilter>(null);
  const listLoading = statuses.some((s) => s.isLoading); // the list waits for every project, so its rows never jump (FR-01.64)
  const taskLinks = useTriageTaskLinks(true);
  const linked = useMemo(() => new Set(taskLinks.keys()), [taskLinks]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useTriageSelection(allEntries, statuses, projectsLoaded);
  const { onFixNow, dialog: fixNowDialog } = useFixNowDialog();
  const withPanel = useDetailPanel();
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const [legendFits, setLegendFits] = useState(true);
  const closeDetail = useCallback(() => setSelected(null), [setSelected]);
  const selectedKey = selected ? entryKey(selected) : null;
  useForgetDraftsOnLeave();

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

  const model = useMemo(
    () =>
      buildBoardModel({
        entries: scoped,
        filters: view.filters,
        sort: view.sort,
        groupBy: view.groupBy,
        search,
        tile,
        linked,
        projects: groupProjects,
      }),
    [scoped, view.filters, view.sort, view.groupBy, search, tile, linked, groupProjects],
  );

  const onNavigateToBoard = (projectId: string): void => {
    setActiveProjectId(projectId);
    navigate("/");
  };
  const onTile = (t: TriageTile): void => {
    if (t === "parked") view.setShowParked(!view.filters.showParked);
    else setTile(t !== "open" && tile !== t ? t : null);
  };

  const several = scopeId === null && realProjects.length > 1;
  const projectLabel = (id: string) => (several ? nameOf(id) : undefined);

  const viewProps = { view, facets: model.facets, parkedCount: model.parkedAll.length };

  return (
    <TriageActionDialogs>
      <DetailProvider selected={selectedKey} onSelect={closeDetail} panel={withPanel ? panel : null}>
        <div className="flex h-full flex-col" style={{ background: "var(--color-bg)" }} data-testid="triage-page">
          <TriagePageHead
            {...viewProps}
            openCount={model.openAll.length}
            scopeId={scopeId}
            onScopeChange={setScopeProjectId}
            search={search}
            onSearch={setSearch}
            legendHidden={!legendFits}
          />

          <div className="inbox-body flex min-h-0 flex-1">
            <div className="inbox-scroll sb-on-dark min-w-0 flex-1 overflow-y-auto pt-4 pb-10 md:pt-6">
              <div className="page-container density-surface inbox-column triage-column">
                {projectsLoading ? (
                  <Skeleton rows={4} label="Loading triage" testId="triage-skeleton" />
                ) : realProjects.length === 0 ? (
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
                      onLegendFit={setLegendFits}
                    >
                      <TriageProjectStatus statuses={scopedStatuses} nameOf={nameOf} named={several} />
                    </TriageTiles>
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
                    {listLoading && <Skeleton rows={4} label="Loading triage" testId="triage-skeleton" />}
                    {!listLoading && (<>
                    <TriageGroupList
                      groups={model.groups}
                      groupBy={view.groupBy}
                      collapsed={view.collapsed}
                      onToggle={view.toggleCollapsed}
                      projectLabel={projectLabel}
                      selectedKey={selectedKey}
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
                          selectedKey={selectedKey}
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
                    </>)}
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
            {withPanel && <aside ref={setPanel} className="inbox-panel" aria-label="Finding details" />}
          </div>

          {selected && (
            <TriageDetailModal
              key={selectedKey}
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

          {fixNowDialog}
        </div>
      </DetailProvider>
    </TriageActionDialogs>
  );
}
