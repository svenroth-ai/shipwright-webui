/*
 * TriageViewSheet — the phone's "View and filters" button and its sheet
 * (FR-01.38): grouping, the two sort levels, row density and every filter of the
 * desktop menus, with Reset view and Done.
 */
import { useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";

import { useDensity } from "../../hooks/useDensity";
import { activeFilterCount } from "../../lib/triageFilterSort";
import { GROUP_BY_VALUES } from "../../lib/triageGrouping";
import { SegmentedControl } from "../common/SegmentedControl";
import { Sheet } from "../common/Sheet";
import { filterSections, type TriageFilterMenuProps } from "./TriageFilterMenu";
import { SortRow } from "./TriageViewMenus";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function TriageViewSheet({ view, facets, parkedCount }: TriageFilterMenuProps) {
  const [open, setOpen] = useState(false);
  const { density, toggleDensity } = useDensity();
  const f = view.filters;
  const changed =
    activeFilterCount(f) > 0 ||
    view.groupBy !== "project" ||
    view.sort.primary.key !== "severity" ||
    view.sort.primary.direction !== "desc";

  const check = (key: string, label: string, count: number, on: boolean, toggle: () => void) => (
    <button key={key} type="button" role="checkbox" aria-checked={on} className="triage-view-check" onClick={toggle} data-testid={`triage-filter-${key}`}>
      <span className="triage-view-box" aria-hidden="true">{on && <Check size={14} />}</span>
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <span className="triage-view-count">{count}</span>
    </button>
  );

  return (
    <>
      <button
        type="button"
        className="triage-view-button chrome-dark-controls"
        aria-label="View and filters"
        aria-haspopup="dialog"
        data-active={changed || undefined}
        data-testid="triage-view-button"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={18} aria-hidden="true" />
        {changed && <span className="triage-view-dot" aria-hidden="true" />}
      </button>
      {open && (
        <Sheet open onOpenChange={setOpen} title="View and filters" initialDetent="full" testId="triage-view-sheet">
          <div className="triage-view">
            <div role="group" aria-label="Group by">
              <p className="triage-view-label">Group by</p>
              <div className="triage-view-chips">
                {GROUP_BY_VALUES.map((g) => (
                  <button key={g} type="button" className="triage-view-chip" aria-pressed={view.groupBy === g} onClick={() => view.setGroupBy(g)} data-testid={`triage-group-${g}`}>
                    {cap(g)}
                  </button>
                ))}
              </div>
            </div>
            <div className="triage-view-sort">
              <SortRow label="Sort by" level={view.sort.primary} onChange={view.setPrimarySort} testId="triage-sort-primary" />
              <SortRow label="Then by" level={view.sort.secondary} onChange={view.setSecondarySort} testId="triage-sort-secondary" />
            </div>
            <div>
              <p className="triage-view-label">Density</p>
              <SegmentedControl
                label="Row density"
                value={density}
                onChange={(next) => next !== density && toggleDensity()}
                options={[
                  { value: "comfortable", label: "Comfortable" },
                  { value: "compact", label: "Compact" },
                ]}
              />
            </div>
            {filterSections(f, facets).map((s) => (
              <div key={s.group} role="group" aria-label={s.label}>
                <p className="triage-view-label triage-view-label--facet">{s.label}</p>
                {s.values.map((v) =>
                  check(`${s.group}-${v}`, s.format ? s.format(v) : v, s.counts[v] ?? 0, (f[s.group] as ReadonlySet<string>).has(v), () => view.toggleFilter(s.group, v)),
                )}
              </div>
            ))}
            {check("show-parked", "Show parked", parkedCount, f.showParked, () => view.setShowParked(!f.showParked))}
          </div>
          <div className="triage-view-foot">
            <button
              type="button"
              className="btn-outline"
              data-testid="triage-filter-reset-view"
              onClick={() => {
                view.resetView();
                setOpen(false);
              }}
            >
              Reset view
            </button>
            <button type="button" className="triage-view-done" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
