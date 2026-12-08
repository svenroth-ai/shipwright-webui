/*
 * BoardFilterSheet — the phone form of the board's title-bar controls: view,
 * row density, every filter of the desktop bar, and hiding the lanes
 * (FR-01.38). Styles: styles/board.css.
 */
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { useDensity, type DensityMode } from "../../hooks/useDensity";
import { useOrgChartPresence } from "../../hooks/useOrgChartPresence";
import { BOARD_LANE_IDS, setLanePref, useBoardLanePrefs } from "../../lib/boardLanePrefs";
import type { TagMode } from "../../lib/boardFilterModel";
import type { ExternalTaskState } from "../../lib/externalApi";
import { LEAD_WAIT_TAG_PREFIX } from "../../lib/leadTags";
import { taskStateHex, type TaskStateColor } from "../../lib/taskStates";
import { SegmentedControl } from "../common/SegmentedControl";
import { Sheet } from "../common/Sheet";
import { STATUS_FILTER_OPTIONS } from "./BoardStatusFilter";
import { HIDE_LANE_LABEL } from "./LaneFilterMenu";
import { LEAD_TAG_FILTER_OPTIONS } from "./LeadTagFilter";
import { useBoardFacets } from "./useBoardFacets";
import type { TaskBoardView } from "./ViewToggle";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ReturnType<typeof useBoardFilters>;
  view: TaskBoardView;
  onViewChange: (view: TaskBoardView) => void;
}

function Row({ testId, checked, label, count, color, onClick }: {
  testId: string;
  checked: boolean;
  label: string;
  count?: number;
  color?: TaskStateColor;
  onClick: () => void;
}) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} className="sw-action" onClick={onClick} data-testid={testId}>
      <span className="filter-check" aria-hidden="true">{checked && <Check size={16} />}</span>
      {color && <span className="filter-dot" style={{ backgroundColor: taskStateHex(color) }} aria-hidden="true" />}
      <span className="filter-label">{label}</span>
      {count !== undefined && <span className="filter-count">{count}</span>}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="sw-actions">
      <div className="sw-action-heading">{title}</div>
      {children}
    </div>
  );
}

export function BoardFilterSheet({ open, onOpenChange, filters: f, view, onViewChange }: Props) {
  const { stateOptions, tagOptions } = useBoardFacets(f);
  const { density, setDensity } = useDensity();
  const lanes = useBoardLanePrefs();
  // Same gate as the title-bar buttons: no assistants, nothing to filter by.
  const assistants = useOrgChartPresence() !== "absent";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Filters and view" initialDetent="full" testId="board-filter-sheet">
      <div className="filter-segment">
        <span className="sw-action-heading">View</span>
        <SegmentedControl<TaskBoardView>
          label="View"
          value={view}
          onChange={onViewChange}
          testId="filter-sheet-view"
          options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]}
        />
      </div>
      <div className="filter-segment">
        <span className="sw-action-heading">Rows</span>
        <SegmentedControl<DensityMode>
          label="Row density"
          value={density}
          onChange={setDensity}
          testId="filter-sheet-density"
          options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]}
        />
      </div>

      <Group title="Session state">
        {STATUS_FILTER_OPTIONS.map((o) => (
          <Row
            key={o.value}
            testId={`filter-sheet-session-${o.value}`}
            checked={f.statusFilter.has(o.value as ExternalTaskState)}
            label={o.label}
            count={f.statusCounts[o.value] ?? 0}
            onClick={() => f.toggleStatus(o.value)}
          />
        ))}
      </Group>

      <Group title="Task state">
        {stateOptions.map((o) => (
          <Row
            key={o.value}
            testId={`filter-sheet-state-${o.value}`}
            checked={f.taskStateFilter.has(o.value)}
            label={o.label}
            count={o.count}
            color={o.color}
            onClick={() => f.toggleTaskState(o.value)}
          />
        ))}
      </Group>

      <Group title="Tags">
        {tagOptions.length === 0 && <p className="filter-empty">No tags yet — add some in a task's Edit dialog.</p>}
        {tagOptions.map((o) => (
          <Row
            key={o.value}
            testId={`filter-sheet-tag-${o.value}`}
            checked={f.tagFilter.has(o.value)}
            label={o.label}
            count={o.count}
            onClick={() => f.toggleTag(o.value)}
          />
        ))}
        {tagOptions.length > 0 && (
          <SegmentedControl<TagMode>
            label="Tag match"
            value={f.tagMode}
            onChange={f.setTagMode}
            testId="filter-sheet-tag-mode"
            options={[{ value: "any", label: "Any of the selected" }, { value: "all", label: "All of the selected" }]}
          />
        )}
      </Group>

      {assistants && (
        <Group title="Assistants">
          {LEAD_TAG_FILTER_OPTIONS.map((o) => (
            <Row
              key={o.value}
              testId={`filter-sheet-lead-${o.value.slice(0, -1)}`}
              checked={f.leadTagFilter.has(o.value)}
              label={o.label}
              count={f.leadTagCounts[o.value]}
              onClick={() => f.toggleLeadTag(o.value)}
            />
          ))}
          {/* The desktop's one-click "waiting" button is the same filter as above. */}
          <Row
            testId="filter-sheet-waiting"
            checked={f.leadTagFilter.has(LEAD_WAIT_TAG_PREFIX)}
            label="Only tasks waiting on the PO"
            onClick={() => f.toggleLeadTag(LEAD_WAIT_TAG_PREFIX)}
          />
          <Row testId="filter-sheet-claimed" checked={f.claimFilter} label="Only claimed tasks" onClick={f.toggleClaim} />
        </Group>
      )}

      <Group title="Lanes">
        {BOARD_LANE_IDS.map((id) => (
          <Row
            key={id}
            testId={`filter-sheet-hide-${id}`}
            checked={lanes[id].hidden}
            label={HIDE_LANE_LABEL[id]}
            onClick={() => setLanePref(id, { hidden: !lanes[id].hidden })}
          />
        ))}
      </Group>

      <div className="filter-footer">
        <button type="button" className="filter-clear" onClick={f.clearAllFilters} data-testid="filter-sheet-clear">
          Clear filters
        </button>
        <button type="button" className="btn-primary" onClick={() => onOpenChange(false)} data-testid="filter-sheet-done">
          Done
        </button>
      </div>
    </Sheet>
  );
}
