/*
 * BoardFilterSheet — the phone form of the board's title-bar controls: view,
 * density, every filter of the desktop bar, and hiding the lanes (FR-01.38).
 * Each filter group starts with "All", as the desktop menus do.
 * Styles: styles/board.css.
 */
import { Check, LayoutGrid, List } from "lucide-react";
import type { ReactNode } from "react";

import type { useBoardFilters } from "../../hooks/useBoardFilters";
import { useDensity, type DensityMode } from "../../hooks/useDensity";
import { useOrgChartPresence } from "../../hooks/useOrgChartPresence";
import { BOARD_LANE_IDS, setLanePref, showAllLanes, useBoardLanePrefs } from "../../lib/boardLanePrefs";
import type { TagMode } from "../../lib/boardFilterModel";
import type { ExternalTaskState } from "../../lib/externalApi";
import { taskStateHex, type TaskStateColor } from "../../lib/taskStates";
import { sessionBadgeLabel } from "../../lib/sessionStateLabel";
import { SegmentedControl } from "../common/SegmentedControl";
import { Sheet } from "../common/Sheet";
import { STATUS_FILTER_OPTIONS } from "./BoardStatusFilter";
import { HIDE_LANE_LABEL } from "./LaneFilterMenu";
import { LEAD_TAG_FILTER_OPTIONS } from "./LeadTagFilter";
import { PHONE_LIST_SORTS, type PhoneListSort } from "./phoneListSort";
import { useBoardFacets } from "./useBoardFacets";
import type { TaskBoardView } from "./ViewToggle";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ReturnType<typeof useBoardFilters>;
  view: TaskBoardView;
  onViewChange: (view: TaskBoardView) => void;
  sort?: PhoneListSort;
  onSortChange?: (sort: PhoneListSort) => void;
  title?: string;
  showLaneReset?: boolean;
  projectGrade?: ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
}

function Row({ testId, checked, label, count, color, radio, onClick }: {
  testId: string;
  checked: boolean;
  label: string;
  count?: number;
  color?: TaskStateColor;
  radio?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" role={radio ? "radio" : "checkbox"} aria-checked={checked} className="sw-action" onClick={onClick} data-testid={testId}>
      <span className={radio ? "filter-check filter-check--radio" : "filter-check"} aria-hidden="true">
        {checked && <Check size={14} strokeWidth={3} />}
      </span>
      {color && <span className="filter-dot" style={{ backgroundColor: taskStateHex(color) }} aria-hidden="true" />}
      <span className="filter-label">{label}</span>
      {count !== undefined && <span className="filter-count">{count}</span>}
    </button>
  );
}

/** An on/off setting, not a filter choice: the app's shared switch. */
function Toggle({ testId, checked, label, onChange }: { testId: string; checked: boolean; label: string; onChange: () => void }) {
  return (
    <label className="sw-action sw-switch-row">
      <span className="filter-label">{label}</span>
      <input type="checkbox" className="sw-switch" checked={checked} onChange={onChange} data-testid={testId} />
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="sw-actions">
      <div className="filter-eyebrow">{title}</div>
      {children}
    </div>
  );
}

export function BoardFilterSheet({ open, onOpenChange, filters: f, view, onViewChange, sort, onSortChange, title = "Filters and view", showLaneReset, projectGrade, onCloseAutoFocus }: Props) {
  const { stateOptions, stateTotal, tagOptions } = useBoardFacets(f);
  const { density, setDensity } = useDensity();
  const lanes = useBoardLanePrefs();
  // Same gate as the title-bar buttons: no assistants, nothing to filter by.
  const assistants = useOrgChartPresence() !== "absent";
  const sessionTotal = STATUS_FILTER_OPTIONS.reduce((n, o) => n + (f.statusCounts[o.value] ?? 0), 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} initialDetent="full" testId="board-filter-sheet" onCloseAutoFocus={onCloseAutoFocus}
      onInteractOutside={projectGrade ? (event) => {
        const target = event.detail.originalEvent.target;
        // The report stays mounted across orientation changes, outside the
        // sheet's portal. A touch closing it must not dismiss both layers.
        if (target instanceof Element && target.closest('[data-compliance-layer]')) event.preventDefault();
      } : undefined}
    >
      {projectGrade}
      <div className="filter-segment">
        <span className="filter-title">View</span>
        <SegmentedControl<TaskBoardView>
          label="View"
          value={view}
          onChange={onViewChange}
          testId="filter-sheet-view"
          options={[
            { value: "board", label: <><LayoutGrid size={16} aria-hidden="true" />Board</> },
            { value: "list", label: <><List size={16} aria-hidden="true" />List</> },
          ]}
        />
      </div>
      <div className="filter-segment">
        <span className="filter-title">Density</span>
        <SegmentedControl<DensityMode>
          label="Row density"
          value={density}
          onChange={setDensity}
          testId="filter-sheet-density"
          options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]}
        />
      </div>

      {view === "list" && onSortChange && (
        <Group title="Sort">
          {PHONE_LIST_SORTS.map((o) => (
            <Row key={o.value} radio testId={`filter-sheet-sort-${o.value}`} checked={sort === o.value} label={o.label} onClick={() => onSortChange(o.value)} />
          ))}
        </Group>
      )}

      <Group title="Session state">
        <Row testId="filter-sheet-session-all" checked={f.statusFilter.size === 0} label="All" count={sessionTotal} onClick={f.clearStatusFilter} />
        {STATUS_FILTER_OPTIONS.map((o) => (
          <Row
            key={o.value}
            testId={`filter-sheet-session-${o.value}`}
            checked={f.statusFilter.has(o.value as ExternalTaskState)}
            label={sessionBadgeLabel(o.value)}
            count={f.statusCounts[o.value] ?? 0}
            onClick={() => f.toggleStatus(o.value)}
          />
        ))}
      </Group>

      <Group title="Task state">
        <Row testId="filter-sheet-state-all" checked={f.taskStateFilter.size === 0} label="All" count={stateTotal} onClick={f.clearTaskStateFilter} />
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
        {tagOptions.length > 0 && (
          <Row testId="filter-sheet-tag-all" checked={f.tagFilter.size === 0} label="All" count={stateTotal} onClick={f.clearTagFilter} />
        )}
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
          <div role="radiogroup" aria-label="Tag match" className="filter-mode" data-testid="filter-sheet-tag-mode">
            {(["any", "all"] as TagMode[]).map((mode) => (
              <Row
                key={mode}
                radio
                testId={`filter-sheet-tag-mode-${mode}`}
                checked={f.tagMode === mode}
                label={mode === "any" ? "Any of the selected" : "All of the selected"}
                onClick={() => f.setTagMode(mode)}
              />
            ))}
          </div>
        )}
      </Group>

      {assistants && (
        <Group title="Assistants">
          <Row testId="filter-sheet-lead-all" checked={f.leadTagFilter.size === 0} label="All" count={f.leadTagTotal} onClick={f.clearLeadTagFilter} />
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
          <Toggle testId="filter-sheet-claimed" checked={f.claimFilter} label="Only claimed tasks" onChange={f.toggleClaim} />
        </Group>
      )}

      <Group title="Lanes">
        {showLaneReset && (
          <Row testId="filter-sheet-show-all-lanes" checked={BOARD_LANE_IDS.every((id) => !lanes[id].hidden)} label="Show all" onClick={showAllLanes} />
        )}
        {BOARD_LANE_IDS.map((id) => (
          <Toggle
            key={id}
            testId={`filter-sheet-hide-${id}`}
            checked={lanes[id].hidden}
            label={HIDE_LANE_LABEL[id]}
            onChange={() => setLanePref(id, { hidden: !lanes[id].hidden })}
          />
        ))}
      </Group>

      <div className="filter-footer">
        <button
          type="button"
          className="btn-outline"
          onClick={() => {
            f.clearAllFilters();
            showAllLanes();
          }}
          data-testid="filter-sheet-clear"
        >
          Clear filters
        </button>
        <button type="button" className="btn-primary" onClick={() => onOpenChange(false)} data-testid="filter-sheet-done">
          Done
        </button>
      </div>
    </Sheet>
  );
}
