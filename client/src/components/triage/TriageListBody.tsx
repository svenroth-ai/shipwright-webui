/*
 * TriageListBody - what stands under the pills and filters of the Triage page: the
 * skeleton on the first load (FR-01.64), else the lanes, the Parked lane, its hint and
 * the empty / filtered-out states. Never both a skeleton and an empty state. After the
 * first load a scope switch to a project still loading shows one "Loading <project>…" line
 * instead of a blank body.
 */
import type { TriageProjectStatus } from "../../hooks/useTriage";
import { Skeleton } from "../common/Skeleton";
import { TriageGroupList } from "./TriageGroupList";
import { TriageLane } from "./TriageLane";
import { TriageListStates } from "./TriageListStates";
import type { BoardModel } from "../../lib/triageBoardModel";
import type { TriageEntry } from "../../lib/triageFilterSort";
import type { GroupBy } from "../../lib/triageGrouping";
import type { FixNowIntent } from "./fixNowIntent";

interface Props {
  loading: boolean;
  nameOf: (projectId: string) => string;
  busy: boolean; // some project in view is still loading (after the first load: a scope switch)
  model: BoardModel;
  statuses: readonly TriageProjectStatus[];
  groupBy: GroupBy;
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  showParked: boolean;
  projectLabel: (projectId: string) => string | undefined;
  selectedKey: string | null;
  onOpen: (e: TriageEntry) => void;
  onFixNow: (projectId: string, intent: FixNowIntent) => void;
  onNavigateToBoard: (projectId: string) => void;
  onReorderProject: (movedId: string, overId: string) => void;
  onClear: () => void;
}

export function TriageListBody({ loading, busy, nameOf, model, statuses, showParked, onClear, ...lane }: Props) {
  if (loading) return <Skeleton rows={4} label="Loading triage" testId="triage-skeleton" />;
  const rowless = model.visibleOpen.length === 0 && model.visibleParked.length === 0;
  const loadingIds = statuses.filter((s) => s.isLoading).map((s) => s.projectId);
  const { groupBy, collapsed, onToggle, projectLabel, selectedKey, onOpen, onFixNow, onNavigateToBoard, onReorderProject } = lane;
  return (
    <>
      {busy && rowless && (
        <div className="inbox-card inbox-empty-card flex !max-w-[600px] flex-col items-start p-6 text-left" role="status" data-testid="triage-loading-scope">
          <p className="m-0 text-sm" style={{ color: "var(--color-muted)" }}>
            Loading {loadingIds.length === 1 ? nameOf(loadingIds[0]!) : "projects"}…
          </p>
        </div>
      )}
      <TriageGroupList
        groups={model.groups}
        groupBy={groupBy}
        collapsed={collapsed}
        onToggle={onToggle}
        projectLabel={projectLabel}
        selectedKey={selectedKey}
        onOpen={onOpen}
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
            onOpen={onOpen}
            onFixNow={onFixNow}
            onNavigateToBoard={onNavigateToBoard}
          />
        </div>
      )}
      {model.hiddenParked > 0 && !showParked && (
        <p className="mt-3 text-xs text-[var(--muted)]" data-testid="triage-parked-hidden-hint">
          {model.hiddenParked} parked item{model.hiddenParked === 1 ? "" : "s"} hidden — switch on
          &ldquo;Show parked&rdquo; in the filter menu to see them.
        </p>
      )}
      <TriageListStates model={model} statuses={statuses} showParked={showParked} onClear={onClear} />
    </>
  );
}
